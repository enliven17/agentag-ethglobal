// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {RejectCredit, ReenterCredit} from "./OwnerRegistry.t.sol";
import {V2TestBase} from "./V2TestBase.sol";
import {Digests} from "../../src/v2/Digests.sol";
import {OwnerRegistry} from "../../src/v2/OwnerRegistry.sol";

contract OwnerRegistryBanTest is V2TestBase {
    function test_secondDistinctReportStartsChallengeWindow() public {
        _readyReports(1 ether);
        _report(merchant1);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Active));
        assertEq(registry.reportersOf(owner).length, 1);
        _report(merchant2);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.PendingBan));
        assertEq(registry.owners(owner).banAt, block.timestamp + registry.challengeWindow());
        assertEq(registry.bondOf(owner), 1 ether);
    }

    function test_sameMerchantTwiceReverts() public {
        _readyReports(1 ether);
        _report(merchant1);
        vm.expectRevert(OwnerRegistry.AlreadyReported.selector);
        registry.report(merchant1, owner, REASON, "");
    }

    function test_unapprovedMerchantCannotReport() public {
        _enroll(1 ether);
        _merchant(merchant1, PAY_TO_1);
        vm.expectRevert(OwnerRegistry.MerchantInactive.selector);
        registry.report(merchant1, owner, REASON, "");
    }

    function test_badReportDoesNotCountOrConsumeNonce() public {
        _readyReports(1 ether);
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.report(merchant1, owner, REASON, "bad");
        assertEq(registry.reportersOf(owner).length, 0);
        assertEq(registry.nonces(merchant1), 0);
    }

    function test_finalizeAfterWindowSlashesToReporters() public {
        _readyReports(2 ether);
        _pendingBan();
        vm.expectRevert(OwnerRegistry.WindowOpen.selector);
        registry.finalizeBan(owner);
        vm.warp(registry.owners(owner).banAt);
        vm.prank(address(0xCAFE));
        registry.finalizeBan(owner);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Banned));
        assertEq(registry.bondOf(owner), 0);
        assertEq(registry.credits(PAY_TO_1), 1 ether);
        assertEq(registry.credits(PAY_TO_2), 1 ether);
        registry.claim(PAY_TO_1);
        registry.claim(PAY_TO_2);
        assertEq(token.balanceOf(PAY_TO_1), 1 ether);
        assertEq(token.balanceOf(PAY_TO_2), 1 ether);
    }

    function test_remainderGoesToFirstReporter() public {
        _readyReports(1 ether + 1);
        _ban();
        assertEq(registry.credits(PAY_TO_1), 0.5 ether + 1);
        assertEq(registry.credits(PAY_TO_2), 0.5 ether);
    }

    function test_appealThenUpheld() public {
        _readyReports(1 ether);
        _pendingBan();
        uint256 banAt = registry.owners(owner).banAt;
        bytes memory sig = _sig(address(registry), Digests.APPEAL, owner, registry.nonces(owner), "");
        vm.warp(banAt);
        vm.expectRevert(OwnerRegistry.WindowClosed.selector);
        registry.appeal(owner, sig);
        vm.warp(banAt - 1);
        registry.appeal(owner, sig);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Appealed));
        vm.expectRevert(abi.encodeWithSelector(OwnerRegistry.WrongStatus.selector, OwnerRegistry.Status.Appealed));
        registry.finalizeBan(owner);
        _resolve(true);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Banned));
        assertEq(registry.bondOf(owner), 0);
        assertEq(registry.credits(PAY_TO_1), 0.5 ether);
    }

    function test_appealOverturnedPenalizesReporters() public {
        _readyReports(1 ether);
        _pendingBan();
        _appeal();
        _resolve(false);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Active));
        assertEq(registry.bondOf(owner), 1 ether + 2 * registry.reportPenalty());
        assertEq(registry.merchants(merchant1).bond, registry.merchantBond() - registry.reportPenalty());
        assertFalse(registry.isActiveMerchant(merchant1));
        assertEq(registry.reportersOf(owner).length, 0);
        assertFalse(registry.reported(owner, merchant1));
        assertEq(registry.owners(owner).banAt, 0);
    }

    function test_penaltyCappedByRemainingMerchantBond() public {
        OwnerRegistry.Config memory cfg = _config();
        cfg.reportPenalty = cfg.merchantBond + 1;
        registry = new OwnerRegistry(verifier, governor, cfg, token);
        token.approve(address(registry), type(uint256).max);
        _readyReports(1 ether);
        _pendingBan();
        _appeal();
        _resolve(false);
        assertEq(registry.bondOf(owner), 1 ether + 2 * cfg.merchantBond);
        assertEq(registry.merchants(merchant1).bond, 0);
    }

    function test_reportsStillLandWhileUnbonding() public {
        _readyReports(1 ether);
        _unbond();
        _ban();
        vm.expectRevert(abi.encodeWithSelector(OwnerRegistry.WrongStatus.selector, OwnerRegistry.Status.Banned));
        registry.withdrawBond(owner, payable(PAY_TO_1), "");
    }

    function test_thirdReportWhilePendingSharesSlashWithoutResettingWindow() public {
        _readyReports(1 ether + 1);
        _pendingBan();
        uint64 banAt = registry.owners(owner).banAt;
        (bytes32 third,) = verifier.register("third", 0);
        _merchant(third, address(0x1003));
        _approve(third, true);
        _report(third);
        assertEq(registry.owners(owner).banAt, banAt);
        vm.warp(banAt);
        registry.finalizeBan(owner);
        assertEq(registry.credits(PAY_TO_1), uint256(1 ether + 1) / 3 + uint256(1 ether + 1) % 3);
        assertEq(registry.credits(PAY_TO_2), uint256(1 ether + 1) / 3);
    }

    function test_onlyGovernorResolves() public {
        _readyReports(1 ether);
        _pendingBan();
        _appeal();
        bytes memory sig = _sig(address(registry), Digests.RESOLVE, merchant1, 0, abi.encode(owner, true));
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.resolve(owner, true, sig);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Appealed));
    }

    function test_claimCanBeRelayedAndOnlyPaysPayTo() public {
        _readyReports(2 ether);
        _ban();
        vm.prank(address(0xCAFE));
        registry.claim(PAY_TO_1);
        assertEq(token.balanceOf(PAY_TO_1), 1 ether);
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
        vm.expectRevert("rejected");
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
        assertEq(token.balanceOf(address(receiver)), 1 ether);
    }

    function test_bannedOwnerCannotEnrollAgain() public {
        _readyReports(1 ether);
        _ban();
        vm.expectRevert(OwnerRegistry.AlreadyEnrolled.selector);
        registry.enroll(owner, 1 ether, "");
    }

    function test_reportInactiveOwner() public {
        _merchant(merchant1, PAY_TO_1);
        _approve(merchant1, true);
        vm.expectRevert(OwnerRegistry.OwnerNotActive.selector);
        registry.report(merchant1, owner, REASON, "");
    }

    function _unbond() internal {
        registry.requestUnbond(owner, _sig(address(registry), Digests.UNBOND, owner, registry.nonces(owner), ""));
    }

    function _readyReports(uint256 bond) internal {
        _enroll(bond);
        _merchant(merchant1, PAY_TO_1);
        _merchant(merchant2, PAY_TO_2);
        _approve(merchant1, true);
        _approve(merchant2, true);
    }

    function _appeal() internal {
        registry.appeal(owner, _sig(address(registry), Digests.APPEAL, owner, registry.nonces(owner), ""));
    }

    function _resolve(bool upheld) internal {
        registry.resolve(
            owner,
            upheld,
            _sig(address(registry), Digests.RESOLVE, governor, registry.nonces(governor), abi.encode(owner, upheld))
        );
    }
}
