// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Keys are keccak256(publicKey); signatures authorize a raw 32-byte digest.
interface IPQVerifier {
    function alg() external view returns (string memory);
    function registerParts() external view returns (uint256);

    /// @notice Register one part, idempotently, and report whether the key is ready.
    function register(bytes calldata pk, uint256 part) external returns (bytes32 keyId, bool done);

    function isRegistered(bytes32 keyId) external view returns (bool);

    /// @notice False, never a revert, for bad input or an unregistered key.
    function verify(bytes32 keyId, bytes32 digest, bytes calldata sig) external view returns (bool);
}
