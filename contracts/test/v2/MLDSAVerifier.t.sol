// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {MLDSAVerifier} from "../../src/v2/MLDSAVerifier.sol";
import {MLDSAKeyFactory} from "mldsa-solidity/MLDSAKeyFactory.sol";
import {ML_DSA_87} from "mldsa-solidity/IMLDSAVerifier.sol";

contract MLDSAVerifierTest is Test {
    MLDSAKeyFactory internal factory;
    MLDSAVerifier internal verifier;

    function setUp() public {
        factory = new MLDSAKeyFactory();
        verifier = new MLDSAVerifier(address(factory));
    }

    function test_algorithmAndParts() public view {
        assertEq(verifier.alg(), "ml-dsa-87");
        assertEq(verifier.registerParts(), 3);
    }

    function test_unregisteredKeyReturnsFalse() public view {
        assertFalse(verifier.isRegistered(keccak256("unknown")));
        assertFalse(verifier.verify(keccak256("unknown"), keccak256("digest"), "bad"));
    }

    function test_invalidPartReverts() public {
        vm.expectRevert(MLDSAVerifier.InvalidPart.selector);
        verifier.register("", 3);
    }

    function test_badPublicKeyReverts() public {
        vm.expectRevert(MLDSAKeyFactory.InvalidPublicKey.selector);
        verifier.register("", 2);
    }

    function test_registrationLookupFailureReturnsFalse() public {
        bytes32 keyId = keccak256("key");
        vm.mockCallRevert(address(factory), abi.encodeCall(factory.isRegistered, (ML_DSA_87, keyId)), hex"deadbeef");
        assertFalse(verifier.isRegistered(keyId));
        assertFalse(verifier.verify(keyId, bytes32(0), ""));
    }

    function test_verifierFailureReturnsFalse() public {
        bytes32 keyId = keccak256("key");
        bytes32 digest = keccak256("digest");
        vm.mockCall(address(factory), abi.encodeCall(factory.isRegistered, (ML_DSA_87, keyId)), abi.encode(true));
        vm.mockCallRevert(
            address(factory),
            abi.encodeCall(factory.verify, (ML_DSA_87, keyId, abi.encodePacked(digest), bytes("bad"))),
            hex"deadbeef"
        );
        assertFalse(verifier.verify(keyId, digest, "bad"));
    }

    function test_verifyPassesExactlyThe32ByteDigest() public {
        bytes32 keyId = keccak256("key");
        bytes32 digest = keccak256("digest");
        bytes memory sig = hex"1234";
        vm.mockCall(address(factory), abi.encodeCall(factory.isRegistered, (ML_DSA_87, keyId)), abi.encode(true));
        vm.mockCall(
            address(factory),
            abi.encodeCall(factory.verify, (ML_DSA_87, keyId, abi.encodePacked(digest), sig)),
            abi.encode(true)
        );
        assertTrue(verifier.verify(keyId, digest, sig));
    }

    function test_registerSkipsEachStoredAPart() public {
        bytes memory pk = bytes("key");
        bytes32 keyId = keccak256(pk);
        for (uint256 part; part < 2; ++part) {
            vm.mockCall(
                address(factory),
                abi.encodeCall(factory.aPartStatus, (ML_DSA_87, keyId, part)),
                abi.encode(MLDSAKeyFactory.AStatus.Stored)
            );
            vm.mockCallRevert(
                address(factory), abi.encodeCall(factory.registerAPart, (ML_DSA_87, pk, part)), hex"deadbeef"
            );
            (bytes32 registeredId, bool done) = verifier.register(pk, part);
            assertEq(registeredId, keyId);
            assertFalse(done);
        }
    }

    function test_realFixtureRegistrationAndVerification() public {
        string memory path = string.concat(vm.projectRoot(), "/test/fixtures/pq.json");
        if (!vm.exists(path)) {
            vm.skip(true);
            return;
        }
        string memory fixture = vm.readFile(path);
        assertEq(vm.parseJsonString(fixture, ".alg"), "ml-dsa-87");
        bytes memory pk = vm.parseJsonBytes(fixture, ".pk");
        bytes32 keyId = vm.parseJsonBytes32(fixture, ".keyId");
        bytes32 digest = vm.parseJsonBytes32(fixture, ".digest");
        bytes memory sig = vm.parseJsonBytes(fixture, ".sig");
        bytes memory badSig = vm.parseJsonBytes(fixture, ".badSig");
        assertEq(keccak256(pk), keyId);
        for (uint256 part; part < 3; ++part) {
            (bytes32 registeredId, bool done) = verifier.register(pk, part);
            assertEq(registeredId, keyId);
            assertEq(done, part == 2);
            (registeredId, done) = verifier.register(pk, part);
            assertEq(registeredId, keyId);
            assertEq(done, part == 2);
        }
        assertTrue(verifier.isRegistered(keyId));
        assertTrue(verifier.verify(keyId, digest, sig));
        assertFalse(verifier.verify(keyId, digest, badSig));
        assertFalse(verifier.verify(keyId, digest, ""));
        assertFalse(verifier.verify(keyId, bytes32(uint256(digest) ^ 1), sig));
        assertFalse(verifier.verify(bytes32(uint256(keyId) ^ 1), digest, sig));
    }
}
