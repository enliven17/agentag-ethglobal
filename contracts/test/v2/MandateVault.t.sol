// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {V2TestBase} from "./V2TestBase.sol";
import {Digests} from "../../src/v2/Digests.sol";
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

    receive() external payable {
        try vault.pay(agent, merchant, 1, 99, sig) {}
        catch {
            blocked = true;
        }
    }
}

contract MandateVaultTest is V2TestBase {
    MandateVault internal vault;
    bytes32 internal constant NAME = keccak256("agent.eth");

    function setUp() public override {
        super.setUp();
        vault = new MandateVault(verifier, registry);
        _enroll(1 ether);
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

    function test_issueRequiresBoundAgent() public {
        bytes32[] memory ids = _list(merchant1);
        vm.expectRevert(MandateVault.NotBoundOwner.selector);
        vault.issue(owner, agent, NAME, 1 ether, uint64(block.timestamp + 1 days), ids, "");
    }

    function test_issueRequiresActiveOwner() public {
        _bind();
        _ban();
        bytes32[] memory ids = _list(merchant1);
        vm.expectRevert(MandateVault.OwnerNotActive.selector);
        vault.issue(owner, agent, NAME, 1 ether, uint64(block.timestamp + 1 days), ids, "");
    }

    function test_issueRejectsPastExpiry() public {
        _bind();
        bytes32[] memory ids = _list(merchant1);
        vm.expectRevert(MandateVault.Expired.selector);
        vault.issue(owner, agent, NAME, 1 ether, uint64(block.timestamp), ids, "");
    }

    function test_issueBadSignatureAndReplay() public {
        _bind();
        bytes32[] memory ids = _list(merchant1);
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig =
            _sig(address(vault), Digests.ISSUE, owner, 0, abi.encode(agent, NAME, uint128(1 ether), expiry, ids));
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1 ether, expiry, ids, "bad");
        assertEq(vault.nonces(owner), 0);
        vault.issue(owner, agent, NAME, 1 ether, expiry, ids, sig);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1 ether, expiry, ids, sig);
    }

    function test_payHappyPathByRelayer() public {
        _ready(2 ether, 3 ether);
        bytes memory sig = _paySig(merchant1, 0.5 ether, 42);
        vm.expectEmit(true, true, false, true, address(vault));
        emit MandateVault.Paid(agent, merchant1, 0.5 ether, 42);
        vm.prank(address(0xCAFE));
        vault.pay(agent, merchant1, 0.5 ether, 42, sig);
        assertEq(PAY_TO_1.balance, 0.5 ether);
        assertEq(vault.balanceOf(agent), 1.5 ether);
        assertTrue(vault.usedPay(agent, 42));
        (bytes32 ownerId, bytes32 nameNode, uint128 cap, uint64 expiry, bool revoked, uint128 spent) =
            vault.mandateOf(agent);
        assertEq(ownerId, owner);
        assertEq(nameNode, NAME);
        assertEq(cap, 3 ether);
        assertEq(expiry, block.timestamp + 1 days);
        assertFalse(revoked);
        assertEq(spent, 0.5 ether);
        assertEq(vault.nonces(owner), 1);
    }

    function test_payNoMandate() public {
        vm.expectRevert(MandateVault.NoMandate.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payNonceUsedFirstEvenAfterRevoke() public {
        _ready(2 ether, 3 ether);
        _pay(merchant1, 1, 7);
        _revoke();
        vm.expectRevert(MandateVault.NonceUsed.selector);
        vault.pay(agent, merchant1, 1, 7, "bad");
    }

    function test_payRevoked() public {
        _ready(2 ether, 3 ether);
        _revoke();
        vm.expectRevert(MandateVault.Revoked.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payExpiredAtBoundary() public {
        _ready(2 ether, 3 ether);
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(MandateVault.Expired.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payOwnerNotActiveAfterBan() public {
        _ready(2 ether, 3 ether);
        _ban();
        vm.expectRevert(MandateVault.OwnerNotActive.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payMerchantNotAllowedBeforeActiveCheck() public {
        _ready(2 ether, 3 ether);
        _approve(merchant2, false);
        vm.expectRevert(MandateVault.MerchantNotAllowed.selector);
        vault.pay(agent, merchant2, 1, 0, "");
    }

    function test_payMerchantNotActive() public {
        _ready(2 ether, 3 ether);
        _approve(merchant1, false);
        vm.expectRevert(MandateVault.MerchantNotActive.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_payOverCapBeforeBalanceAndSignature() public {
        _ready(1, 2);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.pay(agent, merchant1, 3, 0, "bad");
    }

    function test_payCapIsCumulative() public {
        _ready(3 ether, 1 ether);
        _pay(merchant1, 0.75 ether, 0);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.pay(agent, merchant1, 0.5 ether, 1, "");
    }

    function test_payAtCapWorksAndCannotOverflow() public {
        uint128 maximum = type(uint128).max;
        vm.deal(address(this), maximum);
        _ready(maximum, maximum);
        _pay(merchant1, maximum, 0);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.pay(agent, merchant1, 1, 1, "");
    }

    function test_payInsufficientBalanceBeforeSignature() public {
        _ready(1, 3);
        vm.expectRevert(MandateVault.InsufficientBalance.selector);
        vault.pay(agent, merchant1, 2, 0, "bad");
    }

    function test_payBadSignatureHasNoEffects() public {
        _ready(2 ether, 3 ether);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.pay(agent, merchant1, 1 ether, 0, "bad");
        assertFalse(vault.usedPay(agent, 0));
        assertEq(vault.balanceOf(agent), 2 ether);
        (,,,,, uint128 spent) = vault.mandateOf(agent);
        assertEq(spent, 0);
    }

    function test_paySignatureBindsAmountAndMerchant() public {
        _ready(2 ether, 3 ether);
        bytes memory sig = _paySig(merchant1, 1 ether, 0);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.pay(agent, merchant1, 0.5 ether, 0, sig);
    }

    function test_newIssueReplacesAllowlistResetsSpentButKeepsUsedPay() public {
        _ready(2 ether, 3 ether);
        _pay(merchant1, 1, 0);
        _revoke();
        _issue(_list(merchant2), 1 ether);
        assertFalse(vault.isAllowed(agent, merchant1));
        assertTrue(vault.isAllowed(agent, merchant2));
        (,,,, bool revoked, uint128 spent) = vault.mandateOf(agent);
        assertFalse(revoked);
        assertEq(spent, 0);
        vm.expectRevert(MandateVault.NonceUsed.selector);
        vault.pay(agent, merchant2, 1, 0, "");
        _pay(merchant2, 1, 1);
    }

    function test_emptyAllowlistReplacesPreviousList() public {
        _ready(2 ether, 3 ether);
        _issue(new bytes32[](0), 3 ether);
        assertFalse(vault.isAllowed(agent, merchant1));
        assertFalse(vault.isAllowed(agent, merchant2));
    }

    function test_revokeBadSignature() public {
        _ready(2 ether, 3 ether);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.revoke(owner, agent, "bad");
        (,,,, bool revoked,) = vault.mandateOf(agent);
        assertFalse(revoked);
    }

    function test_withdrawOwnerSignedAndRelayed() public {
        _ready(2 ether, 3 ether);
        address to = address(0xCAFE);
        bytes memory sig = _withdrawSig(owner, to, 1 ether);
        vm.prank(address(0xBEEF));
        vault.withdrawAgent(owner, agent, to, 1 ether, sig);
        assertEq(to.balance, 1 ether);
        assertEq(vault.balanceOf(agent), 1 ether);
        assertEq(vault.nonces(owner), 2);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.withdrawAgent(owner, agent, to, 1 ether, sig);
    }

    function test_withdrawBadSignature() public {
        _ready(2 ether, 3 ether);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.withdrawAgent(owner, agent, PAY_TO_1, 1 ether, "bad");
        assertEq(vault.balanceOf(agent), 2 ether);
    }

    function test_otherOwnerCannotWithdrawOrRevoke() public {
        _ready(2 ether, 3 ether);
        bytes memory sig = _withdrawSig(governor, PAY_TO_1, 1 ether);
        vm.expectRevert(MandateVault.NotBoundOwner.selector);
        vault.withdrawAgent(governor, agent, PAY_TO_1, 1 ether, sig);
        sig = _sig(address(vault), Digests.REVOKE, governor, 0, abi.encode(agent));
        vm.expectRevert(MandateVault.NotBoundOwner.selector);
        vault.revoke(governor, agent, sig);
    }

    function test_withdrawWorksBeforeIssueAndAfterBan() public {
        _bind();
        vault.deposit{value: 2 ether}(agent);
        _ban();
        vault.withdrawAgent(owner, agent, PAY_TO_1, 2 ether, _withdrawSig(owner, PAY_TO_1, 2 ether));
        assertEq(vault.balanceOf(agent), 0);
        assertEq(PAY_TO_1.balance, 2 ether);
    }

    function test_withdrawInsufficientBalance() public {
        _ready(1 ether, 3 ether);
        vm.expectRevert(MandateVault.InsufficientBalance.selector);
        vault.withdrawAgent(owner, agent, PAY_TO_1, 2 ether, "");
    }

    function test_failedWithdrawalRestoresBalanceAndNonce() public {
        _ready(2 ether, 3 ether);
        RejectCredit receiver = new RejectCredit();
        bytes memory sig = _withdrawSig(owner, address(receiver), 1 ether);
        uint256 nonce = vault.nonces(owner);
        vm.expectRevert(MandateVault.TransferFailed.selector);
        vault.withdrawAgent(owner, agent, address(receiver), 1 ether, sig);
        assertEq(vault.nonces(owner), nonce);
        assertEq(vault.balanceOf(agent), 2 ether);
    }

    function test_failedPaymentRestoresNonceSpentAndBalance() public {
        RejectCredit receiver = new RejectCredit();
        bytes32 id;
        (id,) = verifier.register("rejecting-merchant", 0);
        _merchant(id, address(receiver));
        _approve(id, true);
        _bind();
        _issue(_list(id), 3 ether);
        vault.deposit{value: 2 ether}(agent);
        bytes memory sig = _paySig(id, 1 ether, 0);
        vm.expectRevert(MandateVault.TransferFailed.selector);
        vault.pay(agent, id, 1 ether, 0, sig);
        assertFalse(vault.usedPay(agent, 0));
        assertEq(vault.balanceOf(agent), 2 ether);
        (,,,,, uint128 spent) = vault.mandateOf(agent);
        assertEq(spent, 0);
    }

    function test_payBlocksReentry() public {
        ReenterPayment receiver = new ReenterPayment(vault);
        (bytes32 id,) = verifier.register("reentering-merchant", 0);
        _merchant(id, address(receiver));
        _approve(id, true);
        _bind();
        _issue(_list(id), 3 ether);
        vault.deposit{value: 2 ether}(agent);
        receiver.configure(agent, id, _paySig(id, 1, 99));
        _pay(id, 1 ether, 0);
        assertTrue(receiver.blocked());
        assertFalse(vault.usedPay(agent, 99));
        assertEq(vault.balanceOf(agent), 1 ether);
    }

    function test_depositBeforeBindingByAnyone() public {
        vm.deal(address(0xCAFE), 1 ether);
        vm.prank(address(0xCAFE));
        vault.deposit{value: 1 ether}(agent);
        assertEq(vault.balanceOf(agent), 1 ether);
        assertEq(vault.boundOwnerOf(agent), bytes32(0));
        assertFalse(vault.isAllowed(agent, bytes32(0)));
    }

    function test_signatureCannotCrossContractsOrChains() public {
        _bind();
        bytes32[] memory ids = _list(merchant1);
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory fields = abi.encode(agent, NAME, uint128(1 ether), expiry, ids);
        bytes memory sig = _sig(address(registry), Digests.ISSUE, owner, 0, fields);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1 ether, expiry, ids, sig);
        sig = _sig(address(vault), Digests.ISSUE, owner, 0, fields);
        vm.chainId(block.chainid + 1);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 1 ether, expiry, ids, sig);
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
        bytes memory sig =
            _sig(address(vault), Digests.ISSUE, owner, vault.nonces(owner), abi.encode(agent, NAME, cap, expiry, ids));
        vault.issue(owner, agent, NAME, cap, expiry, ids, sig);
    }

    function _ready(uint256 balance, uint128 cap) internal {
        _bind();
        _issue(_list(merchant1), cap);
        vault.deposit{value: balance}(agent);
    }

    function _revoke() internal {
        vault.revoke(owner, agent, _sig(address(vault), Digests.REVOKE, owner, vault.nonces(owner), abi.encode(agent)));
    }

    function _paySig(bytes32 merchant, uint128 amount, uint256 nonce) internal view returns (bytes memory) {
        return _sig(address(vault), Digests.PAY, agent, nonce, abi.encode(merchant, amount));
    }

    function _pay(bytes32 merchant, uint128 amount, uint256 nonce) internal {
        vault.pay(agent, merchant, amount, nonce, _paySig(merchant, amount, nonce));
    }

    function _withdrawSig(bytes32 signer, address to, uint256 amount) internal view returns (bytes memory) {
        return _sig(address(vault), Digests.WITHDRAW_AGENT, signer, vault.nonces(signer), abi.encode(agent, to, amount));
    }
}
