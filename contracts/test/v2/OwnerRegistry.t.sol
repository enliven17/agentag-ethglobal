// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {V2TestBase} from "./V2TestBase.sol";
import {Digests} from "../../src/v2/Digests.sol";
import {OwnerRegistry} from "../../src/v2/OwnerRegistry.sol";

contract RejectCredit {
    receive() external payable {
        revert();
    }
}

contract ReenterCredit {
    OwnerRegistry internal registry;
    bool public blocked;

    constructor(OwnerRegistry registry_) {
        registry = registry_;
    }

    receive() external payable {
        try registry.claim(address(this)) {}
        catch {
            blocked = true;
        }
    }
}

contract OwnerRegistryTest is V2TestBase {
    function test_enrollHappyPathByRelayer() public {
        bytes memory sig = _sig(address(registry), Digests.ENROLL, owner, 0, "");
        vm.deal(address(0xBEEF), 2 ether);
        vm.prank(address(0xBEEF));
        registry.enroll{value: 2 ether}(owner, sig);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Active));
        assertTrue(registry.isActiveOwner(owner));
        assertEq(registry.bondOf(owner), 2 ether);
        (,, uint256 since, uint256 reports) = registry.owners(owner);
        assertEq(since, block.timestamp);
        assertEq(reports, 0);
    }

    function test_bondTooLow() public {
        vm.expectRevert(OwnerRegistry.BondTooLow.selector);
        registry.enroll{value: 1}(owner, "");
    }

    function test_badSignature() public {
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.enroll{value: 1 ether}(owner, "bad");
        assertEq(registry.bondOf(owner), 0);
    }

    function test_unregisteredOwner() public {
        bytes32 unknown = keccak256("unknown");
        bytes memory sig = _sig(address(registry), Digests.ENROLL, unknown, 0, "");
        vm.expectRevert(OwnerRegistry.KeyNotRegistered.selector);
        registry.enroll{value: 1 ether}(unknown, sig);
    }

    function test_doubleEnroll() public {
        _enroll(1 ether);
        vm.expectRevert(OwnerRegistry.AlreadyEnrolled.selector);
        registry.enroll{value: 1 ether}(owner, "");
    }

    function test_merchantEnrollAndGovernorApprove() public {
        _merchant(merchant1, PAY_TO_1);
        assertFalse(registry.isActiveMerchant(merchant1));
        (address payTo, bytes32 hostHash, uint256 bond, bool active, bool exists) = registry.merchants(merchant1);
        assertEq(payTo, PAY_TO_1);
        assertEq(hostHash, HOST);
        assertEq(bond, 0.5 ether);
        assertFalse(active);
        assertTrue(exists);
        _approve(merchant1, true);
        assertTrue(registry.isActiveMerchant(merchant1));
        assertEq(registry.merchantPayTo(merchant1), PAY_TO_1);
        assertEq(registry.nonces(governor), 1);
    }

    function test_merchantBondTooLow() public {
        vm.expectRevert(OwnerRegistry.BondTooLow.selector);
        registry.enrollMerchant{value: 1}(merchant1, PAY_TO_1, HOST, "");
    }

    function test_merchantBadSignature() public {
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.enrollMerchant{value: 0.5 ether}(merchant1, PAY_TO_1, HOST, "bad");
    }

    function test_doubleMerchantEnroll() public {
        _merchant(merchant1, PAY_TO_1);
        vm.expectRevert(OwnerRegistry.AlreadyEnrolled.selector);
        registry.enrollMerchant{value: 0.5 ether}(merchant1, PAY_TO_1, HOST, "");
    }

    function test_approvalBadSignatureAndReplay() public {
        _merchant(merchant1, PAY_TO_1);
        bytes memory sig = _sig(address(registry), Digests.APPROVE_MERCHANT, governor, 0, abi.encode(merchant1, true));
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.approveMerchant(merchant1, true, "bad");
        registry.approveMerchant(merchant1, true, sig);
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.approveMerchant(merchant1, true, sig);
    }

    function test_reportUnapprovedMerchant() public {
        _enroll(1 ether);
        _merchant(merchant1, PAY_TO_1);
        vm.expectRevert(OwnerRegistry.MerchantNotActive.selector);
        registry.report(merchant1, owner, REASON, "");
    }

    function test_sameMerchantCannotReportTwice() public {
        _readyReports(1 ether);
        _report(merchant1);
        assertEq(registry.reportersOf(owner), 1);
        assertEq(registry.nonces(merchant1), 1);
        vm.expectRevert(OwnerRegistry.AlreadyReported.selector);
        registry.report(merchant1, owner, keccak256("another reason"), "");
    }

    function test_badReportDoesNotCountOrConsumeNonce() public {
        _readyReports(1 ether);
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.report(merchant1, owner, REASON, "bad");
        assertEq(registry.reportersOf(owner), 0);
        assertEq(registry.nonces(merchant1), 0);
    }

    function test_twoDistinctReportersBanAndSplitBond() public {
        _readyReports(2 ether);
        _report(merchant1);
        vm.expectEmit(true, true, false, true, address(registry));
        emit OwnerRegistry.Reported(merchant2, owner, REASON);
        vm.expectEmit(true, false, false, true, address(registry));
        emit OwnerRegistry.Banned(owner);
        vm.expectEmit(true, true, false, true, address(registry));
        emit OwnerRegistry.Credited(owner, PAY_TO_1, 1 ether);
        vm.expectEmit(true, true, false, true, address(registry));
        emit OwnerRegistry.Credited(owner, PAY_TO_2, 1 ether);
        vm.expectEmit(true, false, false, true, address(registry));
        emit OwnerRegistry.Slashed(owner, 2 ether);
        _report(merchant2);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Banned));
        assertFalse(registry.isActiveOwner(owner));
        assertEq(registry.bondOf(owner), 0);
        assertEq(registry.reportersOf(owner), 2);
        assertEq(registry.credits(PAY_TO_1), 1 ether);
        assertEq(registry.credits(PAY_TO_2), 1 ether);
    }

    function test_remainderGoesToLastReporter() public {
        _readyReports(1 ether + 1);
        _ban();
        assertEq(registry.credits(PAY_TO_1), 0.5 ether);
        assertEq(registry.credits(PAY_TO_2), 0.5 ether + 1);
    }

    function test_claimCanBeRelayedAndOnlyPaysPayTo() public {
        _readyReports(2 ether);
        _ban();
        vm.prank(address(0xCAFE));
        registry.claim(PAY_TO_1);
        assertEq(PAY_TO_1.balance, 1 ether);
        assertEq(registry.credits(PAY_TO_1), 0);
        assertEq(registry.credits(PAY_TO_2), 1 ether);
        vm.expectRevert(OwnerRegistry.NoCredit.selector);
        registry.claim(PAY_TO_1);
    }

    function test_failedClaimPreservesCredit() public {
        RejectCredit receiver = new RejectCredit();
        _enroll(2 ether);
        _merchant(merchant1, address(receiver));
        _merchant(merchant2, PAY_TO_2);
        _approve(merchant1, true);
        _approve(merchant2, true);
        _ban();
        vm.expectRevert(OwnerRegistry.TransferFailed.selector);
        registry.claim(address(receiver));
        assertEq(registry.credits(address(receiver)), 1 ether);
    }

    function test_claimBlocksReentry() public {
        ReenterCredit receiver = new ReenterCredit(registry);
        _enroll(2 ether);
        _merchant(merchant1, address(receiver));
        _merchant(merchant2, PAY_TO_2);
        _approve(merchant1, true);
        _approve(merchant2, true);
        _ban();
        registry.claim(address(receiver));
        assertTrue(receiver.blocked());
        assertEq(address(receiver).balance, 1 ether);
    }

    function test_bannedOwnerCannotEnrollAgain() public {
        _readyReports(1 ether);
        _ban();
        vm.expectRevert(OwnerRegistry.AlreadyEnrolled.selector);
        registry.enroll{value: 1 ether}(owner, "");
    }

    function test_reportInactiveOwner() public {
        _merchant(merchant1, PAY_TO_1);
        _approve(merchant1, true);
        vm.expectRevert(OwnerRegistry.OwnerNotActive.selector);
        registry.report(merchant1, owner, REASON, "");
    }

    function _readyReports(uint256 bond) internal {
        _enroll(bond);
        _merchant(merchant1, PAY_TO_1);
        _merchant(merchant2, PAY_TO_2);
        _approve(merchant1, true);
        _approve(merchant2, true);
    }
}
