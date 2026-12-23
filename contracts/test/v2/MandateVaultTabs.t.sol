// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {RejectCredit} from "./OwnerRegistry.t.sol";
import {V2TestBase} from "./V2TestBase.sol";
import {Digests} from "../../src/v2/Digests.sol";
import {MandateVault} from "../../src/v2/MandateVault.sol";
import {OwnerRegistry} from "../../src/v2/OwnerRegistry.sol";

contract ReenterTab {
    MandateVault internal vault;
    bytes32 internal tab;
    bytes internal sig;
    bool public blocked;

    constructor(MandateVault v) {
        vault = v;
    }

    function configure(bytes32 id, bytes memory s) external {
        tab = id;
        sig = s;
    }

    function tokensReceived() external {
        try vault.closeTab(tab, 300_000, sig) {}
        catch (bytes memory reason) {
            blocked = bytes4(reason) == bytes4(keccak256("ReentrancyGuardReentrantCall()"));
        }
    }
}

contract MandateVaultTabsTest is V2TestBase {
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
        _issue(merchant1, 5_000_000, 2 days);
        vault.deposit(agent, 10_000_000);
    }

    function test_openTabHappyPath() public {
        bytes32 id = _open(0, 1_000_000);
        assertEq(id, Digests.tabId(agent, 0));
        MandateVault.Tab memory tab = vault.tabs(id);
        assertEq(tab.amount, 1_000_000);
        assertEq(tab.agentId, agent);
        assertEq(tab.merchantId, merchant1);
        assertEq(tab.epoch, 1);
        assertEq(vault.balanceOf(agent), 9_000_000);
        assertEq(vault.mandateOf(agent).spent, 1_000_000);
        (,, uint128 spent) = registry.tierOf(owner);
        assertEq(spent, 1_000_000);
    }

    function test_openTabChecksEveryLimit() public {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        vm.expectRevert(MandateVault.MerchantNotAllowed.selector);
        vault.openTab(agent, 0, merchant2, 1, expiry, "");
        _approve(merchant1, false);
        vm.expectRevert(OwnerRegistry.MerchantInactive.selector);
        vault.openTab(agent, 0, merchant1, 1, expiry, "");
        _approve(merchant1, true);
        vm.expectRevert(MandateVault.TabTooLong.selector);
        vault.openTab(agent, 0, merchant1, 1, uint64(block.timestamp + 1 days + 1), "");
        vm.expectRevert(MandateVault.TabTooLong.selector);
        vault.openTab(agent, 0, merchant1, 1, uint64(block.timestamp), "");
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.openTab(agent, 0, merchant1, 5_000_001, expiry, "");
        _issue(merchant1, 20_000_000, 2 days);
        vm.expectRevert(MandateVault.InsufficientBalance.selector);
        vault.openTab(agent, 0, merchant1, 10_000_001, expiry, "");
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.openTab(agent, 0, merchant1, 1, expiry, "bad");
        _open(0, 1_000_000);
        vm.expectRevert(MandateVault.TabNonceUsed.selector);
        vault.openTab(agent, 0, merchant1, 1, expiry, "bad");
        bytes memory sig = _openSig(1, merchant1, 1, expiry);
        vm.expectRevert(abi.encodeWithSelector(OwnerRegistry.OverTierLimit.selector, uint128(0)));
        vault.openTab(agent, 1, merchant1, 1, expiry, sig);
        vault.revoke(owner, agent, _sig(address(vault), Digests.REVOKE, owner, vault.nonces(owner), abi.encode(agent)));
        vm.expectRevert(MandateVault.MandateInactive.selector);
        vault.openTab(agent, 2, merchant2, 1, expiry, "");
    }

    function test_closePaysMerchantAndRefundsRest() public {
        bytes32 id = _open(0, 1_000_000);
        vault.closeTab(id, 300_000, _voucher(id, 300_000));
        assertEq(token.balanceOf(PAY_TO_1), 300_000);
        assertEq(vault.balanceOf(agent), 9_700_000);
        assertEq(vault.mandateOf(agent).spent, 300_000);
        assertEq(registry.owners(owner).paidTabs, 1);
        assertEq(registry.owners(owner).distinctMerchants, 1);
        assertTrue(vault.tabs(id).settled);
        (,, uint128 charged) = registry.tierOf(owner);
        assertEq(charged, 1_000_000); // Tier limits bound reservations, not only final spend.
    }

    function test_closeAtZeroDoesNotCountAsPaid() public {
        bytes32 id = _open(0, 1_000_000);
        vault.closeTab(id, 0, _voucher(id, 0));
        assertEq(registry.owners(owner).paidTabs, 0);
        assertEq(vault.balanceOf(agent), 10_000_000);
        assertEq(vault.mandateOf(agent).spent, 0);
    }

    function test_closeTwiceReverts() public {
        bytes32 id = _open(0, 1_000_000);
        bytes memory sig = _voucher(id, 300_000);
        vault.closeTab(id, 300_000, sig);
        vm.expectRevert(MandateVault.TabSettled.selector);
        vault.closeTab(id, 300_000, sig);
    }

    function test_closeAfterExpiryRevertsThenRefundWorks() public {
        bytes32 id = _open(0, 1_000_000);
        vm.warp(vault.tabs(id).expiry + 1);
        bytes memory sig = _voucher(id, 300_000);
        vm.expectRevert(MandateVault.TabExpired.selector);
        vault.closeTab(id, 300_000, sig);
        vault.refundTab(id);
        assertEq(vault.balanceOf(agent), 10_000_000);
        assertEq(vault.mandateOf(agent).spent, 0);
        vm.expectRevert(MandateVault.TabSettled.selector);
        vault.refundTab(id);
    }

    function test_refundBeforeExpiryReverts() public {
        bytes32 id = _open(0, 1_000_000);
        vm.warp(vault.tabs(id).expiry);
        vm.expectRevert(MandateVault.TabNotExpired.selector);
        vault.refundTab(id);
        vault.closeTab(id, 1, _voucher(id, 1));
    }

    function test_voucherAboveTabReverts() public {
        bytes32 id = _open(0, 1_000_000);
        vm.expectRevert(MandateVault.OverTab.selector);
        vault.closeTab(id, 1_000_001, "");
    }

    function test_voucherForAnotherTabRejected() public {
        bytes32 id = _open(0, 500_000);
        bytes32 other = _open(1, 500_000);
        bytes memory sig = _voucher(other, 1);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.closeTab(id, 1, sig);
    }

    function test_openTabStaysClosableAfterBan() public {
        bytes32 id = _open(0, 500_000);
        _pendingBan();
        vault.closeTab(id, 300_000, _voucher(id, 300_000));
        uint64 expiry = uint64(block.timestamp + 1 hours);
        bytes memory sig = _openSig(1, merchant1, 1, expiry);
        vm.expectRevert(OwnerRegistry.OwnerNotActive.selector);
        vault.openTab(agent, 1, merchant1, 1, expiry, sig);
        assertEq(token.balanceOf(PAY_TO_1), 300_000);
    }

    function test_refundAfterReissueDoesNotUnderflow() public {
        bytes32 id = _open(0, 1_000_000);
        _issue(merchant2, 5_000_000, 2 days);
        vm.warp(vault.tabs(id).expiry + 1);
        vault.refundTab(id);
        assertEq(vault.mandateOf(agent).spent, 0);
        assertEq(vault.balanceOf(agent), 10_000_000);
    }

    function test_closeAfterReissueDoesNotReduceNewSpent() public {
        bytes32 id = _open(0, 500_000);
        _issue(merchant1, 5_000_000, 2 days);
        _open(1, 500_000);
        vault.closeTab(id, 1, _voucher(id, 1));
        assertEq(vault.mandateOf(agent).spent, 500_000);
    }

    function test_revocationDoesNotCancelOpenTabs() public {
        bytes32 id = _open(0, 500_000);
        vault.revoke(owner, agent, _sig(address(vault), Digests.REVOKE, owner, vault.nonces(owner), abi.encode(agent)));
        vault.closeTab(id, 300_000, _voucher(id, 300_000));
        assertEq(token.balanceOf(PAY_TO_1), 300_000);
    }

    function test_reentrantPayToCannotDoubleClose() public {
        ReenterTab receiver = new ReenterTab(vault);
        (bytes32 merchant,) = verifier.register("reentrant-tab", 0);
        _merchant(merchant, address(receiver));
        _approve(merchant, true);
        _issue(merchant, 5_000_000, 2 days);
        uint64 expiry = uint64(block.timestamp + 1 hours);
        bytes32 id = vault.openTab(agent, 0, merchant, 1_000_000, expiry, _openSig(0, merchant, 1_000_000, expiry));
        bytes memory sig = _voucher(id, 300_000);
        receiver.configure(id, sig);
        vault.closeTab(id, 300_000, sig);
        assertTrue(receiver.blocked());
        assertEq(token.balanceOf(address(receiver)), 300_000);
        assertEq(registry.owners(owner).paidTabs, 1);
    }

    function test_failedCloseRestoresEscrowAndPaidCounters() public {
        RejectCredit receiver = new RejectCredit();
        (bytes32 merchant,) = verifier.register("reject-close", 0);
        _merchant(merchant, address(receiver));
        _approve(merchant, true);
        _issue(merchant, 5_000_000, 2 days);
        uint64 expiry = uint64(block.timestamp + 1 hours);
        bytes32 id = vault.openTab(agent, 0, merchant, 1_000_000, expiry, _openSig(0, merchant, 1_000_000, expiry));
        bytes memory sig = _voucher(id, 300_000);
        vm.expectRevert("rejected");
        vault.closeTab(id, 300_000, sig);
        assertFalse(vault.tabs(id).settled);
        assertEq(vault.balanceOf(agent), 9_000_000);
        assertEq(vault.mandateOf(agent).spent, 1_000_000);
        assertEq(registry.owners(owner).paidTabs, 0);
        assertEq(registry.owners(owner).distinctMerchants, 0);
    }

    function test_merchantSuspensionDoesNotCancelOpenTab() public {
        bytes32 id = _open(0, 500_000);
        _approve(merchant1, false);
        vault.closeTab(id, 1, _voucher(id, 1));
        assertEq(token.balanceOf(PAY_TO_1), 1);
    }

    function test_openTabExpiredMandateIsInactive() public {
        vm.warp(vault.mandateOf(agent).expiry);
        vm.expectRevert(MandateVault.MandateInactive.selector);
        vault.openTab(agent, 0, merchant2, 1, uint64(block.timestamp + 1), "");
    }

    function test_openTabCapAdditionCannotOverflow() public {
        _open(0, 1);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.openTab(agent, 1, merchant1, type(uint128).max, uint64(block.timestamp + 1), "");
    }

    function test_withdrawCannotTakeEscrow() public {
        _open(0, 1_000_000);
        vm.expectRevert(MandateVault.InsufficientBalance.selector);
        vault.withdraw(owner, agent, PAY_TO_1, 9_000_001, "");
    }

    function test_closedTabNonceCannotBeReusedAfterReissue() public {
        bytes32 id = _open(0, 1);
        vault.closeTab(id, 0, _voucher(id, 0));
        _issue(merchant1, 5_000_000, 2 days);
        vm.expectRevert(MandateVault.TabNonceUsed.selector);
        vault.openTab(agent, 0, merchant1, 1, uint64(block.timestamp + 1), "");
    }

    function test_unknownTabCannotSettle() public {
        vm.expectRevert(MandateVault.TabNotFound.selector);
        vault.refundTab(bytes32(0));
        vm.expectRevert(MandateVault.TabNotFound.selector);
        vault.closeTab(bytes32(0), 0, "");
    }

    function test_tabExpiryCannotExceedMandate() public {
        _issue(merchant1, 5_000_000, 1 hours);
        vm.expectRevert(MandateVault.TabTooLong.selector);
        vault.openTab(agent, 0, merchant1, 1, uint64(block.timestamp + 1 hours + 1), "");
    }

    function _issue(bytes32 merchant, uint128 cap, uint64 duration) internal {
        bytes32[] memory ids = new bytes32[](1);
        ids[0] = merchant;
        uint64 expiry = uint64(block.timestamp + duration);
        vault.issue(
            owner,
            agent,
            NAME,
            cap,
            expiry,
            ids,
            session,
            _sig(
                address(vault),
                Digests.ISSUE,
                owner,
                vault.nonces(owner),
                abi.encode(agent, NAME, cap, expiry, ids, session)
            ),
            vault.boundOwnerOf(agent) == bytes32(0)
                ? _sig(address(vault), Digests.BIND_AGENT, agent, 0, abi.encode(owner))
                : bytes("")
        );
    }

    function _open(uint256 nonce, uint128 amount) internal returns (bytes32) {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        return vault.openTab(agent, nonce, merchant1, amount, expiry, _openSig(nonce, merchant1, amount, expiry));
    }

    function _openSig(uint256 nonce, bytes32 merchant, uint128 amount, uint64 expiry)
        internal
        view
        returns (bytes memory)
    {
        return _sessionSig(address(vault), Digests.OPEN_TAB, agent, nonce, abi.encode(merchant, amount, expiry));
    }

    function _voucher(bytes32 id, uint128 amount) internal view returns (bytes memory) {
        return _sessionSig(address(vault), Digests.VOUCHER, agent, 0, abi.encode(id, amount));
    }
}
