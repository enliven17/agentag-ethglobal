// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {V2TestBase} from "./V2TestBase.sol";
import {Digests} from "../../src/v2/Digests.sol";
import {OwnerRegistry} from "../../src/v2/OwnerRegistry.sol";

contract RejectCredit {
    function tokensReceived() external pure {
        revert("rejected");
    }
}

contract ReenterCredit {
    OwnerRegistry internal registry;
    bool public blocked;

    constructor(OwnerRegistry registry_) {
        registry = registry_;
    }

    function tokensReceived() external {
        try registry.claim(address(this)) {}
        catch {
            blocked = true;
        }
    }
}

contract OwnerRegistryTest is V2TestBase {
    function test_enrollNeedsRegisteredKeyBondAndSignature() public {
        bytes32 unknown = keccak256("unknown");
        vm.expectRevert(OwnerRegistry.KeyNotRegistered.selector);
        registry.enroll(unknown, 1 ether, "");
        vm.expectRevert(OwnerRegistry.BondTooLow.selector);
        registry.enroll(owner, 1, "");
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.enroll(owner, 1 ether, "bad");
        _enroll(1 ether);
        OwnerRegistry.Owner memory o = registry.owners(owner);
        assertEq(uint256(o.status), uint256(OwnerRegistry.Status.Active));
        assertEq(o.bond, 1 ether);
        assertEq(o.joinedAt, block.timestamp);
        assertTrue(registry.isActiveOwner(owner));
        assertEq(uint256(registry.ownerStatus(owner)), uint256(registry.statusOf(owner)));
    }

    function test_enrollHappyPathByRelayer() public {
        bytes memory sig = _sig(address(registry), Digests.ENROLL, owner, 0, "");
        token.mint(address(0xBEEF), 2 ether);
        vm.prank(address(0xBEEF));
        token.approve(address(registry), type(uint256).max);
        vm.prank(address(0xBEEF));
        registry.enroll(owner, 2 ether, sig);
        assertEq(registry.bondOf(owner), 2 ether);
    }

    function test_cannotEnrollTwice() public {
        _enroll(1 ether);
        vm.expectRevert(OwnerRegistry.AlreadyEnrolled.selector);
        registry.enroll(owner, 1 ether, "");
    }

    function test_unbondThenWithdrawAfterDelay() public {
        _enroll(1 ether);
        _unbond();
        uint256 unbondAt = registry.owners(owner).unbondAt;
        assertEq(unbondAt, block.timestamp + registry.unbondDelay());
        bytes memory sig =
            _sig(address(registry), Digests.WITHDRAW_BOND, owner, registry.nonces(owner), abi.encode(PAY_TO_1));
        vm.expectRevert(OwnerRegistry.TooEarly.selector);
        registry.withdrawBond(owner, payable(PAY_TO_1), sig);
        vm.warp(unbondAt);
        registry.withdrawBond(owner, payable(PAY_TO_1), sig);
        assertEq(token.balanceOf(PAY_TO_1), 1 ether);
        assertEq(registry.bondOf(owner), 0);
        assertEq(uint256(registry.statusOf(owner)), uint256(OwnerRegistry.Status.Withdrawn));
    }

    function test_ownerActionsUseNonces() public {
        _enroll(1 ether);
        bytes memory sig = _sig(address(registry), Digests.UNBOND, owner, registry.nonces(owner), "");
        registry.requestUnbond(owner, sig);
        assertEq(registry.nonces(owner), 1);
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.requestUnbond(owner, sig);
    }

    function test_topUpAddsBond() public {
        _enroll(registry.minBond());
        registry.topUp(owner, 123);
        assertEq(registry.bondOf(owner), registry.minBond() + 123);
    }

    function test_topUpRejectsUnknownAndBannedOwner() public {
        vm.expectRevert(abi.encodeWithSelector(OwnerRegistry.WrongStatus.selector, OwnerRegistry.Status.None));
        registry.topUp(owner, 1);
        _readyReports(1 ether);
        _ban();
        vm.expectRevert(abi.encodeWithSelector(OwnerRegistry.WrongStatus.selector, OwnerRegistry.Status.Banned));
        registry.topUp(owner, 1);
    }

    function test_merchantInactiveUntilGovernorApproves() public {
        _merchant(merchant1, PAY_TO_1);
        OwnerRegistry.Merchant memory m = registry.merchants(merchant1);
        assertEq(m.payTo, PAY_TO_1);
        assertEq(m.hostHash, HOST);
        assertEq(m.bond, registry.merchantBond());
        assertTrue(m.enrolled);
        assertFalse(m.active);
        vm.expectRevert(OwnerRegistry.MerchantInactive.selector);
        registry.merchantPayTo(merchant1);
        _approve(merchant1, true);
        assertTrue(registry.isActiveMerchant(merchant1));
        assertEq(registry.merchantPayTo(merchant1), PAY_TO_1);
        _approve(merchant1, false);
        assertFalse(registry.isActiveMerchant(merchant1));
        vm.expectRevert(OwnerRegistry.MerchantInactive.selector);
        registry.merchantPayTo(merchant1);
    }

    function test_onlyGovernorApproves() public {
        _merchant(merchant1, PAY_TO_1);
        bytes memory sig = _sig(address(registry), Digests.APPROVE_MERCHANT, merchant1, 0, abi.encode(merchant1, true));
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.approveMerchant(merchant1, true, sig);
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

    function test_merchantEnrollmentRejectsInvalidInputs() public {
        vm.expectRevert(OwnerRegistry.BondTooLow.selector);
        registry.enrollMerchant(merchant1, payable(PAY_TO_1), HOST, 1, "");
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.enrollMerchant(merchant1, payable(PAY_TO_1), HOST, 1 ether, "bad");
        vm.expectRevert(OwnerRegistry.InvalidPayTo.selector);
        registry.enrollMerchant(merchant1, payable(address(0)), HOST, 1 ether, "");
        _merchant(merchant1, PAY_TO_1);
        vm.expectRevert(OwnerRegistry.AlreadyEnrolled.selector);
        registry.enrollMerchant(merchant1, payable(PAY_TO_1), HOST, 1 ether, "");
    }

    function test_setVaultOnceByDeployer() public {
        vm.prank(PAY_TO_1);
        vm.expectRevert(OwnerRegistry.NotDeployer.selector);
        registry.setVault(PAY_TO_1);
        registry.setVault(PAY_TO_1);
        assertEq(registry.vault(), PAY_TO_1);
        vm.expectRevert(OwnerRegistry.VaultSet.selector);
        registry.setVault(PAY_TO_2);
    }

    function test_governorMustBeRegistered() public {
        vm.expectRevert(OwnerRegistry.KeyNotRegistered.selector);
        new OwnerRegistry(verifier, keccak256("unknown"), _config(), token);
    }

    function test_withdrawFailurePreservesBond() public {
        RejectCredit receiver = new RejectCredit();
        _enroll(1 ether);
        _unbond();
        vm.warp(registry.owners(owner).unbondAt);
        bytes memory sig = _sig(
            address(registry), Digests.WITHDRAW_BOND, owner, registry.nonces(owner), abi.encode(address(receiver))
        );
        vm.expectRevert("rejected");
        registry.withdrawBond(owner, payable(address(receiver)), sig);
        assertEq(registry.bondOf(owner), 1 ether);
        assertEq(registry.nonces(owner), 1);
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
}
