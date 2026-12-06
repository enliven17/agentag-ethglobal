// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {V2TestBase} from "./V2TestBase.sol";
import {Digests} from "../../src/v2/Digests.sol";
import {OwnerRegistry} from "../../src/v2/OwnerRegistry.sol";

contract OwnerRegistryTierTest is V2TestBase {
    bytes32 internal attester;
    bytes32 internal constant NULLIFIER = keccak256("identity");

    function setUp() public override {
        super.setUp();
        registry.setVault(address(this));
        (attester,) = verifier.register("attester", 0);
        _enroll(registry.minBond());
    }

    function test_newOwnerIsTierZero() public view {
        (uint8 tier, uint128 limit, uint128 spent) = registry.tierOf(owner);
        assertEq(tier, 0);
        assertEq(limit, _config().tierDailyLimit[0]);
        assertEq(spent, 0);
    }

    function test_chargeOnlyFromVault() public {
        vm.prank(PAY_TO_1);
        vm.expectRevert(OwnerRegistry.NotVault.selector);
        registry.charge(owner, merchant1, 1);
    }

    function test_chargeEnforcesDailyLimitAndRollsDay() public {
        uint128 limit = _config().tierDailyLimit[0];
        registry.charge(owner, merchant1, limit);
        vm.expectRevert(abi.encodeWithSelector(OwnerRegistry.OverTierLimit.selector, uint128(0)));
        registry.charge(owner, merchant1, 1);
        vm.warp((block.timestamp / 1 days + 1) * 1 days);
        (,, uint128 spent) = registry.tierOf(owner);
        assertEq(spent, 0);
        registry.charge(owner, merchant1, limit);
        assertEq(registry.owners(owner).spentToday, limit);
    }

    function test_tierOneNeedsAgeTwoMerchantsAndPaidTabs() public {
        registry.recordPaid(owner, merchant1, 1);
        registry.recordPaid(owner, merchant1, 1);
        registry.recordPaid(owner, merchant1, 1);
        vm.warp(block.timestamp + registry.tier1Age());
        (uint8 tier,,) = registry.tierOf(owner);
        assertEq(tier, 0);
        registry.recordPaid(owner, merchant2, 1);
        (tier,,) = registry.tierOf(owner);
        assertEq(tier, 1);
        assertEq(registry.owners(owner).distinctMerchants, 2);
        assertEq(registry.owners(owner).paidTabs, 4);
    }

    function test_ageStillRequiredWithPaidHistory() public {
        _history(owner);
        (uint8 tier,,) = registry.tierOf(owner);
        assertEq(tier, 0);
    }

    function test_zeroPaidTabsDoNotCount() public {
        for (uint256 i; i < 5; ++i) {
            registry.recordPaid(owner, merchant1, 0);
        }
        assertEq(registry.owners(owner).paidTabs, 0);
        assertEq(registry.owners(owner).distinctMerchants, 0);
    }

    function test_recordPaidOnlyFromVault() public {
        vm.prank(PAY_TO_1);
        vm.expectRevert(OwnerRegistry.NotVault.selector);
        registry.recordPaid(owner, merchant1, 1);
    }

    function test_tierTwoByAttestationOrBigBond() public {
        _history(owner);
        vm.warp(block.timestamp + registry.tier1Age());
        _approveAttester(true);
        _attest(owner, NULLIFIER);
        (uint8 tier,,) = registry.tierOf(owner);
        assertEq(tier, 2);
        (bytes32 second,) = verifier.register("second", 0);
        registry.enroll{value: registry.minBond()}(second, _sig(address(registry), Digests.ENROLL, second, 0, ""));
        registry.topUp{value: registry.minBond() * 9}(second);
        _history(second);
        vm.warp(block.timestamp + registry.tier1Age());
        (tier,,) = registry.tierOf(second);
        assertEq(tier, 2);
    }

    function test_bannedOwnerNullifierCannotBeReused() public {
        _approveAttester(true);
        _attest(owner, NULLIFIER);
        _readyMerchants();
        _ban();
        assertTrue(registry.nullifierBanned(NULLIFIER));
        (bytes32 second,) = verifier.register("second", 0);
        registry.enroll{value: registry.minBond()}(second, _sig(address(registry), Digests.ENROLL, second, 0, ""));
        _expectAttestRevert(second, NULLIFIER, OwnerRegistry.NullifierBanned.selector);
    }

    function test_nullifierTakenByActiveOwner() public {
        _approveAttester(true);
        _attest(owner, NULLIFIER);
        (bytes32 second,) = verifier.register("second", 0);
        registry.enroll{value: registry.minBond()}(second, _sig(address(registry), Digests.ENROLL, second, 0, ""));
        _expectAttestRevert(second, NULLIFIER, OwnerRegistry.NullifierTaken.selector);
    }

    function test_attestedOwnerCannotReplaceNullifierToReleaseIdentity() public {
        _approveAttester(true);
        _attest(owner, NULLIFIER);
        _expectAttestRevert(owner, keccak256("replacement"), OwnerRegistry.NullifierTaken.selector);
        assertEq(registry.nullifierOf(owner), NULLIFIER);
    }

    function test_withdrawnOwnerNullifierCanBeReused() public {
        _approveAttester(true);
        _attest(owner, NULLIFIER);
        registry.requestUnbond(owner, _sig(address(registry), Digests.UNBOND, owner, registry.nonces(owner), ""));
        vm.warp(registry.owners(owner).unbondAt);
        registry.withdrawBond(
            owner,
            payable(PAY_TO_1),
            _sig(address(registry), Digests.WITHDRAW_BOND, owner, registry.nonces(owner), abi.encode(PAY_TO_1))
        );
        (bytes32 second,) = verifier.register("second", 0);
        registry.enroll{value: registry.minBond()}(second, _sig(address(registry), Digests.ENROLL, second, 0, ""));
        _attest(second, NULLIFIER);
        assertEq(registry.nullifierOf(second), NULLIFIER);
    }

    function test_attesterApprovalAndAttestationUseSignaturesAndNonces() public {
        _expectAttestRevert(owner, NULLIFIER, OwnerRegistry.AttesterInactive.selector);
        bytes memory wrong = _sig(address(registry), Digests.APPROVE_ATTESTER, attester, 0, abi.encode(attester, true));
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.approveAttester(attester, true, wrong);
        _approveAttester(true);
        bytes memory sig =
            _sig(address(registry), Digests.ATTEST, attester, registry.nonces(attester), abi.encode(owner, NULLIFIER));
        registry.attest(attester, owner, NULLIFIER, sig);
        vm.expectRevert(OwnerRegistry.BadSignature.selector);
        registry.attest(attester, owner, NULLIFIER, sig);
        _approveAttester(false);
        _expectAttestRevert(owner, NULLIFIER, OwnerRegistry.AttesterInactive.selector);
    }

    function test_chargeRefusesPendingBan() public {
        _readyMerchants();
        _pendingBan();
        vm.expectRevert(OwnerRegistry.OwnerNotActive.selector);
        registry.charge(owner, merchant1, 1);
        (uint8 tier, uint128 limit,) = registry.tierOf(owner);
        assertEq(tier, 0);
        assertEq(limit, 0);
    }

    function test_recordPaidStillCountsAfterBanForOpenTabs() public {
        _readyMerchants();
        _ban();
        registry.recordPaid(owner, merchant1, 1);
        assertEq(registry.owners(owner).paidTabs, 1);
    }

    function _history(bytes32 id) internal {
        registry.recordPaid(id, merchant1, 1);
        registry.recordPaid(id, merchant1, 1);
        registry.recordPaid(id, merchant2, 1);
    }

    function _readyMerchants() internal {
        _merchant(merchant1, PAY_TO_1);
        _merchant(merchant2, PAY_TO_2);
        _approve(merchant1, true);
        _approve(merchant2, true);
    }

    function _approveAttester(bool active) internal {
        registry.approveAttester(
            attester,
            active,
            _sig(
                address(registry),
                Digests.APPROVE_ATTESTER,
                governor,
                registry.nonces(governor),
                abi.encode(attester, active)
            )
        );
    }

    function _expectAttestRevert(bytes32 id, bytes32 nullifier, bytes4 errorSelector) internal {
        bytes memory sig =
            _sig(address(registry), Digests.ATTEST, attester, registry.nonces(attester), abi.encode(id, nullifier));
        vm.expectRevert(errorSelector);
        registry.attest(attester, id, nullifier, sig);
    }

    function _attest(bytes32 id, bytes32 nullifier) internal {
        registry.attest(
            attester,
            id,
            nullifier,
            _sig(address(registry), Digests.ATTEST, attester, registry.nonces(attester), abi.encode(id, nullifier))
        );
    }
}
