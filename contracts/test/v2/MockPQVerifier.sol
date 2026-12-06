// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IPQVerifier} from "../../src/v2/IPQVerifier.sol";

contract MockPQVerifier is IPQVerifier {
    mapping(bytes32 => bool) public registered;

    event Registered(bytes32 indexed keyId);

    function alg() external pure returns (string memory) {
        return "mock";
    }

    function registerParts() external pure returns (uint256) {
        return 1;
    }

    function register(bytes calldata pk, uint256) external returns (bytes32 keyId, bool done) {
        keyId = keccak256(pk);
        if (!registered[keyId]) {
            registered[keyId] = true;
            emit Registered(keyId);
        }
        return (keyId, true);
    }

    function isRegistered(bytes32 keyId) external view returns (bool) {
        return registered[keyId];
    }

    function verify(bytes32 keyId, bytes32 digest, bytes calldata sig) external view returns (bool) {
        return registered[keyId] && keccak256(sig) == keccak256(abi.encode(keyId, digest));
    }
}
