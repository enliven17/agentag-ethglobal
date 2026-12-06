// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Digests} from "../../src/v2/Digests.sol";
import {OwnerRegistry} from "../../src/v2/OwnerRegistry.sol";
import {MockPQVerifier} from "./MockPQVerifier.sol";

abstract contract V2TestBase is Test {
    MockPQVerifier internal verifier;
    OwnerRegistry internal registry;
    bytes32 internal governor;
    bytes32 internal owner;
    bytes32 internal agent;
    bytes32 internal merchant1;
    bytes32 internal merchant2;
    address payable internal constant PAY_TO_1 = payable(address(0x1001));
    address payable internal constant PAY_TO_2 = payable(address(0x1002));
    bytes32 internal constant HOST = keccak256("shop.example");
    bytes32 internal constant REASON = keccak256("receipt");

    function setUp() public virtual {
        vm.warp(1_000_000);
        vm.deal(address(this), 100 ether);
        verifier = new MockPQVerifier();
        (governor,) = verifier.register("governor", 0);
        (owner,) = verifier.register("owner", 0);
        (agent,) = verifier.register("agent", 0);
        (merchant1,) = verifier.register("merchant1", 0);
        (merchant2,) = verifier.register("merchant2", 0);
        registry = new OwnerRegistry(verifier, governor, _config());
    }

    function _sig(address target, bytes32 action, bytes32 signer, uint256 nonce, bytes memory fields)
        internal
        view
        returns (bytes memory)
    {
        return abi.encode(signer, Digests.digest(block.chainid, target, action, signer, nonce, fields));
    }

    function _enroll(uint256 bond) internal {
        registry.enroll{value: bond}(owner, _sig(address(registry), Digests.ENROLL, owner, 0, ""));
    }

    function _merchant(bytes32 id, address payTo) internal {
        registry.enrollMerchant{value: _config().merchantBond}(
            id, payable(payTo), HOST, _sig(address(registry), Digests.MERCHANT_ENROLL, id, 0, abi.encode(payTo, HOST))
        );
    }

    function _approve(bytes32 id, bool active) internal {
        registry.approveMerchant(
            id,
            active,
            _sig(
                address(registry), Digests.APPROVE_MERCHANT, governor, registry.nonces(governor), abi.encode(id, active)
            )
        );
    }

    function _report(bytes32 id) internal {
        registry.report(
            id,
            owner,
            REASON,
            _sig(address(registry), Digests.REPORT, id, registry.nonces(id), abi.encode(owner, REASON))
        );
    }

    function _pendingBan() internal {
        _report(merchant1);
        _report(merchant2);
    }

    function _ban() internal {
        _pendingBan();
        vm.warp(registry.owners(owner).banAt);
        registry.finalizeBan(owner);
    }

    function _config() internal pure returns (OwnerRegistry.Config memory cfg) {
        cfg = OwnerRegistry.Config({
            minBond: 1e15,
            merchantBond: 2e16,
            reportPenalty: 5e14,
            unbondDelay: 30 days,
            challengeWindow: 120,
            banThreshold: 2,
            tier1Age: 1 hours,
            tier1Tabs: 3,
            tierDailyLimit: [uint128(1_000_000), uint128(10_000_000), uint128(100_000_000)]
        });
    }
}
