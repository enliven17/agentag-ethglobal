// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {V2TestBase} from "./V2TestBase.sol";
import {Digests} from "../../src/v2/Digests.sol";
import {OwnerRegistry} from "../../src/v2/OwnerRegistry.sol";
import {MandateVault} from "../../src/v2/MandateVault.sol";
import {RejectCredit} from "./OwnerRegistry.t.sol";

contract ReenterPayment {
    MandateVault internal vault;
    bytes32 internal agent;
    bytes32 internal merchant;
    bytes internal sig;
    bool public blocked;

    constructor(MandateVault vault_) {
        vault = vault_;
    }

    function configure(bytes32 agent_, bytes32 merchant_, bytes memory sig_) external {
        agent = agent_;
        merchant = merchant_;
        sig = sig_;
    }

    function tokensReceived() external {
        try vault.pay(agent, merchant, 1, 99, sig) {}
        catch (bytes memory reason) {
            blocked = bytes4(reason) == bytes4(keccak256("ReentrancyGuardReentrantCall()"));
        }
    }
}

contract MandateVaultTest is V2TestBase {
    MandateVault internal vault;
    bytes32 internal constant NAME = keccak256("agent.eth");

    function setUp() public override {
        super.setUp();
        vault = new MandateVault(verifier, registry, 1 days);
        token.approve(address(vault), type(uint256).max);
        registry.setVault(address(vault));
        _enroll(1e15);
        _merchant(merchant1, PAY_TO_1);
        _merchant(merchant2, PAY_TO_2);
        _approve(merchant1, true);
        _approve(merchant2, true);
    }

    function test_bindOnceByAgentSignature() public {
        _bind();
        assertEq(vault.boundOwnerOf(agent), owner);
        vm.expectRevert(MandateVault.AlreadyBound.selector);
        vault.bindAgent(agent, owner, "");
    }

    function test_bindRejectsOwnerSignature() public {
        bytes memory sig = _sig(address(vault), Digests.BIND_AGENT, owner, 0, abi.encode(owner));
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.bindAgent(agent, owner, sig);
        assertEq(vault.boundOwnerOf(agent), bytes32(0));
    }

    function test_firstIssueNeedsAgentConsent() public {
        bytes32[] memory ids = _list(merchant1);
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(
            address(vault), Digests.ISSUE, owner, 0, abi.encode(agent, NAME, uint128(1_000_000), expiry, ids, session)
        );
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1_000_000, expiry, ids, session, sig, "");
    }

    function test_firstIssueWithAgentConsentSucceeds() public {
        bytes32[] memory ids = _list(merchant1);
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(
            address(vault), Digests.ISSUE, owner, 0, abi.encode(agent, NAME, uint128(1_000_000), expiry, ids, session)
        );
        bytes memory bind = _sig(address(vault), Digests.BIND_AGENT, agent, 0, abi.encode(owner));
        vm.expectEmit(true, true, false, true, address(vault));
        emit MandateVault.Issued(owner, agent, 1, 1_000_000, expiry, session);
        vault.issue(owner, agent, NAME, 1_000_000, expiry, ids, session, sig, bind);
        assertEq(vault.mandateOf(agent).epoch, 1);
        assertEq(vault.boundOwnerOf(agent), owner);
    }

    function test_squatterCannotTakeABoundAgent() public {
        _bind();
        registry.enroll(governor, 1e15, _sig(address(registry), Digests.ENROLL, governor, 0, ""));
        bytes32[] memory ids = _list(merchant1);
        vm.expectRevert(MandateVault.AgentTaken.selector);
        vault.issue(governor, agent, NAME, 1_000_000, uint64(block.timestamp + 1 days), ids, session, "", "");
    }

    function test_payOverTierLimitAndCountsAsPaidTab() public {
        _ready(2_000_000, 3_000_000);
        _pay(merchant1, 1_000_000, 0);
        assertEq(registry.owners(owner).paidTabs, 1);
        assertEq(registry.owners(owner).distinctMerchants, 1);
        bytes memory sig = _paySig(merchant1, 1, 1);
        vm.expectRevert(abi.encodeWithSelector(OwnerRegistry.OverTierLimit.selector, uint128(0)));
        vault.pay(agent, merchant1, 1, 1, sig);
        assertFalse(vault.usedPay(agent, 1));
        assertEq(vault.balanceOf(agent), 1_000_000);
    }

    function test_payAtZeroDoesNotCountAsPaidTab() public {
        _ready(2_000_000, 3_000_000);
        _pay(merchant1, 0, 0);
        assertEq(registry.owners(owner).paidTabs, 0);
        assertEq(registry.owners(owner).distinctMerchants, 0);
    }

    function test_issueNeedsRegisteredAgent() public {
        bytes32[] memory ids = _list(merchant1);
        vm.expectRevert(MandateVault.KeyNotRegistered.selector);
        vault.issue(owner, keccak256("unregistered"), NAME, 1, uint64(block.timestamp + 1 days), ids, session, "", "");
    }

    function test_issueRefusesInactiveOwner() public {
        _bind();
        _pendingBan();
        bytes32[] memory ids = _list(merchant1);
        vm.expectRevert(MandateVault.OwnerNotActive.selector);
        vault.issue(owner, agent, NAME, 1_000_000, uint64(block.timestamp + 1 days), ids, session, "", "");
    }

    function test_issueRejectsPastExpiry() public {
        _bind();
        bytes32[] memory ids = _list(merchant1);
        vm.expectRevert(MandateVault.Expired.selector);
        vault.issue(owner, agent, NAME, 1_000_000, uint64(block.timestamp), ids, session, "", "");
    }

    function test_issueBadSignatureAndReplay() public {
        _bind();
        bytes32[] memory ids = _list(merchant1);
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(
            address(vault), Digests.ISSUE, owner, 0, abi.encode(agent, NAME, uint128(1_000_000), expiry, ids, session)
        );
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1_000_000, expiry, ids, session, "bad", "");
        assertEq(vault.nonces(owner), 0);
        vault.issue(owner, agent, NAME, 1_000_000, expiry, ids, session, sig, "");
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1_000_000, expiry, ids, session, sig, "");
    }

    function test_payHappyPathByRelayer() public {
        _ready(2_000_000, 3_000_000);
        bytes memory sig = _paySig(merchant1, 500_000, 42);
        vm.expectEmit(true, true, false, true, address(vault));
        emit MandateVault.Paid(agent, merchant1, 500_000, 42);
        vm.prank(address(0xCAFE));
        vault.pay(agent, merchant1, 500_000, 42, sig);
        assertEq(token.balanceOf(PAY_TO_1), 500_000);
        assertEq(vault.balanceOf(agent), 1_500_000);
        assertTrue(vault.usedPay(agent, 42));
        MandateVault.Mandate memory mandate = vault.mandateOf(agent);
        bytes32 ownerId = mandate.ownerId;
        bytes32 nameNode = mandate.nameNode;
        uint128 cap = mandate.cap;
        uint64 expiry = mandate.expiry;
        bool revoked = mandate.revoked;
        uint128 spent = mandate.spent;
        assertEq(ownerId, owner);
        assertEq(nameNode, NAME);
        assertEq(cap, 3_000_000);
        assertEq(expiry, block.timestamp + 1 days);
        assertFalse(revoked);
        assertEq(spent, 500_000);
        assertEq(vault.nonces(owner), 1);
    }

    function test_payNoMandate() public {
        vm.expectRevert(MandateVault.NoMandate.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payNonceUsedFirstEvenAfterRevoke() public {
        _ready(2_000_000, 3_000_000);
        _pay(merchant1, 1, 7);
        _revoke();
        vm.expectRevert(MandateVault.NonceUsed.selector);
        vault.pay(agent, merchant1, 1, 7, "bad");
    }

    function test_payRevoked() public {
        _ready(2_000_000, 3_000_000);
        _revoke();
        vm.expectRevert(MandateVault.RevokedMandate.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payExpiredAtBoundary() public {
        _ready(2_000_000, 3_000_000);
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(MandateVault.Expired.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payOwnerNotActiveAfterBan() public {
        _ready(2_000_000, 3_000_000);
        _ban();
        vm.expectRevert(MandateVault.OwnerNotActive.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payMerchantNotAllowedBeforeActiveCheck() public {
        _ready(2_000_000, 3_000_000);
        _approve(merchant2, false);
        vm.expectRevert(MandateVault.MerchantNotAllowed.selector);
        vault.pay(agent, merchant2, 1, 0, "");
    }

    function test_payMerchantNotActive() public {
        _ready(2_000_000, 3_000_000);
        _approve(merchant1, false);
        vm.expectRevert(OwnerRegistry.MerchantInactive.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payOverCapBeforeBalanceAndSignature() public {
        _ready(1, 2);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.pay(agent, merchant1, 3, 0, "bad");
    }

    function test_payCapIsCumulative() public {
        _ready(3_000_000, 1_000_000);
        _pay(merchant1, 750_000, 0);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.pay(agent, merchant1, 500_000, 1, "");
    }

    function test_payAtCapWorks() public {
        uint128 maximum = 1_000_000;
        vm.deal(address(this), maximum);
        _ready(maximum, maximum);
        _pay(merchant1, maximum, 0);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.pay(agent, merchant1, 1, 1, "");
    }

    function test_payCapAdditionCannotOverflow() public {
        _ready(1, 1);
        _pay(merchant1, 1, 0);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.pay(agent, merchant1, type(uint128).max, 1, "");
    }

    function test_revokeAndWithdrawNeedOwnerSig() public {
        _ready(2_000_000, 3_000_000);
        bytes memory sig = _sig(address(vault), Digests.REVOKE, agent, vault.nonces(owner), abi.encode(agent));
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.revoke(owner, agent, sig);
        sig = _sig(
            address(vault), Digests.WITHDRAW_AGENT, agent, vault.nonces(owner), abi.encode(agent, PAY_TO_1, uint256(1))
        );
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.withdraw(owner, agent, PAY_TO_1, 1, sig);
        vault.withdraw(owner, agent, PAY_TO_1, 1, _withdrawSig(owner, PAY_TO_1, 1));
        assertEq(token.balanceOf(PAY_TO_1), 1);
    }

    function test_withdrawAgentCompatibilityAlias() public {
        _ready(2_000_000, 3_000_000);
        vault.withdrawAgent(owner, agent, PAY_TO_1, 1, _withdrawSig(owner, PAY_TO_1, 1));
        assertEq(token.balanceOf(PAY_TO_1), 1);
    }

    function test_payInsufficientBalanceBeforeSignature() public {
        _ready(1, 3);
        vm.expectRevert(MandateVault.InsufficientBalance.selector);
        vault.pay(agent, merchant1, 2, 0, "bad");
    }

    function test_payBadSignatureHasNoEffects() public {
        _ready(2_000_000, 3_000_000);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.pay(agent, merchant1, 1_000_000, 0, "bad");
        assertFalse(vault.usedPay(agent, 0));
        assertEq(vault.balanceOf(agent), 2_000_000);
        uint128 spent = vault.mandateOf(agent).spent;
        assertEq(spent, 0);
    }

    function test_paySignatureBindsAmountAndMerchant() public {
        _ready(2_000_000, 3_000_000);
        bytes memory sig = _paySig(merchant1, 1_000_000, 0);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.pay(agent, merchant1, 500_000, 0, sig);
    }

    function test_reissueStartsNewEpochAndResetsSpent() public {
        _ready(2_000_000, 3_000_000);
        _pay(merchant1, 1, 0);
        _revoke();
        _issue(_list(merchant2), 1_000_000);
        assertFalse(vault.isAllowed(agent, merchant1));
        assertTrue(vault.isAllowed(agent, merchant2));
        bool revoked = vault.mandateOf(agent).revoked;
        uint128 spent = vault.mandateOf(agent).spent;
        assertFalse(revoked);
        assertEq(spent, 0);
        assertEq(vault.mandateOf(agent).epoch, 2);
        vm.expectRevert(MandateVault.NonceUsed.selector);
        vault.pay(agent, merchant2, 1, 0, "");
        _pay(merchant2, 1, 1);
    }

    function test_emptyAllowlistReplacesPreviousList() public {
        _ready(2_000_000, 3_000_000);
        _issue(new bytes32[](0), 3_000_000);
        assertFalse(vault.isAllowed(agent, merchant1));
        assertFalse(vault.isAllowed(agent, merchant2));
    }

    function test_revokeBadSignature() public {
        _ready(2_000_000, 3_000_000);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.revoke(owner, agent, "bad");
        bool revoked = vault.mandateOf(agent).revoked;
        assertFalse(revoked);
    }

    function test_withdrawOwnerSignedAndRelayed() public {
        _ready(2_000_000, 3_000_000);
        address to = address(0xCAFE);
        bytes memory sig = _withdrawSig(owner, to, 1_000_000);
        vm.prank(address(0xBEEF));
        vault.withdraw(owner, agent, payable(to), 1_000_000, sig);
        assertEq(token.balanceOf(to), 1_000_000);
        assertEq(vault.balanceOf(agent), 1_000_000);
        assertEq(vault.nonces(owner), 2);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.withdraw(owner, agent, payable(to), 1_000_000, sig);
    }

    function test_withdrawBadSignature() public {
        _ready(2_000_000, 3_000_000);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.withdraw(owner, agent, PAY_TO_1, 1_000_000, "bad");
        assertEq(vault.balanceOf(agent), 2_000_000);
    }

    function test_otherOwnerCannotWithdrawOrRevoke() public {
        _ready(2_000_000, 3_000_000);
        bytes memory sig = _withdrawSig(governor, PAY_TO_1, 1_000_000);
        vm.expectRevert(MandateVault.NotOwner.selector);
        vault.withdraw(governor, agent, PAY_TO_1, 1_000_000, sig);
        sig = _sig(address(vault), Digests.REVOKE, governor, 0, abi.encode(agent));
        vm.expectRevert(MandateVault.NotOwner.selector);
        vault.revoke(governor, agent, sig);
    }

    function test_withdrawWorksBeforeIssueAndAfterBan() public {
        _bind();
        vault.deposit(agent, 2_000_000);
        _ban();
        vault.withdraw(owner, agent, PAY_TO_1, 2_000_000, _withdrawSig(owner, PAY_TO_1, 2_000_000));
        assertEq(vault.balanceOf(agent), 0);
        assertEq(token.balanceOf(PAY_TO_1), 2_000_000);
    }

    function test_withdrawMoreThanBalanceReverts() public {
        _ready(1_000_000, 3_000_000);
        vm.expectRevert(MandateVault.InsufficientBalance.selector);
        vault.withdraw(owner, agent, PAY_TO_1, 2_000_000, "");
    }

    function test_failedWithdrawalRestoresBalanceAndNonce() public {
        _ready(2_000_000, 3_000_000);
        RejectCredit receiver = new RejectCredit();
        bytes memory sig = _withdrawSig(owner, address(receiver), 1_000_000);
        uint256 nonce = vault.nonces(owner);
        vm.expectRevert("rejected");
        vault.withdraw(owner, agent, payable(address(receiver)), 1_000_000, sig);
        assertEq(vault.nonces(owner), nonce);
        assertEq(vault.balanceOf(agent), 2_000_000);
    }

    function test_failedPaymentRestoresNonceSpentAndBalance() public {
        RejectCredit receiver = new RejectCredit();
        bytes32 id;
        (id,) = verifier.register("rejecting-merchant", 0);
        _merchant(id, address(receiver));
        _approve(id, true);
        _bind();
        _issue(_list(id), 3_000_000);
        vault.deposit(agent, 2_000_000);
        bytes memory sig = _paySig(id, 1_000_000, 0);
        vm.expectRevert("rejected");
        vault.pay(agent, id, 1_000_000, 0, sig);
        assertFalse(vault.usedPay(agent, 0));
        assertEq(vault.balanceOf(agent), 2_000_000);
        uint128 spent = vault.mandateOf(agent).spent;
        assertEq(spent, 0);
        assertEq(registry.owners(owner).spentToday, 0);
        assertEq(registry.owners(owner).paidTabs, 0);
    }

    function test_payBlocksReentry() public {
        ReenterPayment receiver = new ReenterPayment(vault);
        (bytes32 id,) = verifier.register("reentering-merchant", 0);
        _merchant(id, address(receiver));
        _approve(id, true);
        _bind();
        _issue(_list(id), 3_000_000);
        vault.deposit(agent, 2_000_000);
        receiver.configure(agent, id, _paySig(id, 1, 99));
        _pay(id, 1_000_000, 0);
        assertTrue(receiver.blocked());
        assertFalse(vault.usedPay(agent, 99));
        assertEq(vault.balanceOf(agent), 1_000_000);
    }

    function test_depositBeforeBindingByAnyone() public {
        token.mint(address(0xCAFE), 1_000_000);
        vm.prank(address(0xCAFE));
        token.approve(address(vault), type(uint256).max);
        vm.prank(address(0xCAFE));
        vault.deposit(agent, 1_000_000);
        assertEq(vault.balanceOf(agent), 1_000_000);
        assertEq(vault.boundOwnerOf(agent), bytes32(0));
        assertFalse(vault.isAllowed(agent, bytes32(0)));
    }

    function test_signatureCannotCrossContractsOrChains() public {
        _bind();
        bytes32[] memory ids = _list(merchant1);
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory fields = abi.encode(agent, NAME, uint128(1_000_000), expiry, ids, session);
        bytes memory sig = _sig(address(registry), Digests.ISSUE, owner, 0, fields);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1_000_000, expiry, ids, session, sig, "");
        sig = _sig(address(vault), Digests.ISSUE, owner, 0, fields);
        vm.chainId(block.chainid + 1);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1_000_000, expiry, ids, session, sig, "");
    }

    function _bind() internal {
        vault.bindAgent(agent, owner, _sig(address(vault), Digests.BIND_AGENT, agent, 0, abi.encode(owner)));
    }

    function _list(bytes32 id) internal pure returns (bytes32[] memory ids) {
        ids = new bytes32[](1);
        ids[0] = id;
    }

    function _issue(bytes32[] memory ids, uint128 cap) internal {
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(
            address(vault),
            Digests.ISSUE,
            owner,
            vault.nonces(owner),
            abi.encode(agent, NAME, cap, expiry, ids, session)
        );
        vault.issue(owner, agent, NAME, cap, expiry, ids, session, sig, "");
    }

    function _ready(uint256 balance, uint128 cap) internal {
        _bind();
        _issue(_list(merchant1), cap);
        vault.deposit(agent, balance);
    }

    function _revoke() internal {
        vault.revoke(owner, agent, _sig(address(vault), Digests.REVOKE, owner, vault.nonces(owner), abi.encode(agent)));
    }

    function _paySig(bytes32 merchant, uint128 amount, uint256 nonce) internal view returns (bytes memory) {
        return _sessionSig(address(vault), Digests.PAY, agent, nonce, abi.encode(merchant, amount));
    }

    function _pay(bytes32 merchant, uint128 amount, uint256 nonce) internal {
        vault.pay(agent, merchant, amount, nonce, _paySig(merchant, amount, nonce));
    }

    function _withdrawSig(bytes32 signer, address to, uint256 amount) internal view returns (bytes memory) {
        return _sig(address(vault), Digests.WITHDRAW_AGENT, signer, vault.nonces(signer), abi.encode(agent, to, amount));
    }
}
