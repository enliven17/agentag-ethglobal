// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {MLDSAKeyFactory} from "mldsa-solidity/MLDSAKeyFactory.sol";
import {ML_DSA_87} from "mldsa-solidity/IMLDSAVerifier.sol";
import {IPQVerifier} from "./IPQVerifier.sol";

/// @notice Fixed ML-DSA-87 adapter; changing the verifier requires new callers.
contract MLDSAVerifier is IPQVerifier {
    MLDSAKeyFactory public immutable factory;

    event RegistrationPart(bytes32 indexed keyId, uint256 indexed part, bool done);

    error InvalidFactory();
    error InvalidPart();

    constructor(address factory_) {
        if (factory_.code.length == 0) revert InvalidFactory();
        factory = MLDSAKeyFactory(factory_);
    }

    function alg() external pure returns (string memory) {
        return "ml-dsa-87";
    }

    function registerParts() external pure returns (uint256) {
        return 3;
    }

    function register(bytes calldata pk, uint256 part) external returns (bytes32 keyId, bool done) {
        if (part >= 3) revert InvalidPart();
        keyId = keccak256(pk);
        if (part < 2) {
            // Avoid recomputing the matrix when a relayer retries a stored part.
            if (factory.aPartStatus(ML_DSA_87, keyId, part) != MLDSAKeyFactory.AStatus.Stored) {
                factory.registerAPart(ML_DSA_87, pk, part);
            }
        } else {
            factory.registerT(ML_DSA_87, pk);
        }
        done = factory.isRegistered(ML_DSA_87, keyId);
        emit RegistrationPart(keyId, part, done);
    }

    function isRegistered(bytes32 keyId) public view returns (bool) {
        try factory.isRegistered(ML_DSA_87, keyId) returns (bool registered) {
            return registered;
        } catch {
            return false;
        }
    }

    function verify(bytes32 keyId, bytes32 digest, bytes calldata sig) external view returns (bool) {
        if (!isRegistered(keyId)) return false;
        try factory.verify(ML_DSA_87, keyId, abi.encodePacked(digest), sig) returns (bool valid) {
            return valid;
        } catch {
            return false;
        }
    }
}
