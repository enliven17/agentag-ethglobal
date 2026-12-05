// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";

/// @notice Passkey-signed spending mandates for AI agents.
/// An owner is a passkey (P-256 key). The owner id is keccak256(qx, qy), so bans and
/// reputation follow the person behind the passkey, not the agent wallet.
/// Anyone can relay the signed mandate, so owners never need gas.
contract AgentMandate {
    struct Mandate {
        bytes32 owner;
        uint128 cap; // max spend over the whole mandate, in the payment asset's smallest unit
        uint64 expiry; // unix seconds
        bool revoked;
        string scope; // comma separated hosts the agent may pay, empty = any
    }

    mapping(address agent => Mandate) private _mandates;
    mapping(bytes32 owner => uint256) public nonces;

    event Issued(bytes32 indexed owner, address indexed agent, uint128 cap, uint64 expiry, string scope);
    event Revoked(bytes32 indexed owner, address indexed agent);

    error BadSignature();
    error AgentTaken();
    error NotOwner();
    error Expired();

    function ownerId(bytes32 qx, bytes32 qy) public pure returns (bytes32) {
        return keccak256(abi.encode(qx, qy));
    }

    function issueDigest(bytes32 owner, address agent, uint128 cap, uint64 expiry, string calldata scope)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(block.chainid, address(this), "issue", owner, nonces[owner], agent, cap, expiry, keccak256(bytes(scope)))
        );
    }

    function revokeDigest(bytes32 owner, address agent) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), "revoke", owner, nonces[owner], agent));
    }

    function issue(
        bytes32 qx,
        bytes32 qy,
        address agent,
        uint128 cap,
        uint64 expiry,
        string calldata scope,
        WebAuthn.WebAuthnAuth calldata auth
    ) external {
        if (expiry <= block.timestamp) revert Expired();
        bytes32 owner = ownerId(qx, qy);
        Mandate storage m = _mandates[agent];
        // an agent wallet belongs to one owner until that owner's mandate ends
        if (m.owner != bytes32(0) && m.owner != owner && !m.revoked && m.expiry > block.timestamp) revert AgentTaken();
        _check(issueDigest(owner, agent, cap, expiry, scope), auth, qx, qy, owner);
        _mandates[agent] = Mandate(owner, cap, expiry, false, scope);
        emit Issued(owner, agent, cap, expiry, scope);
    }

    function revoke(bytes32 qx, bytes32 qy, address agent, WebAuthn.WebAuthnAuth calldata auth) external {
        bytes32 owner = ownerId(qx, qy);
        if (_mandates[agent].owner != owner) revert NotOwner();
        _check(revokeDigest(owner, agent), auth, qx, qy, owner);
        _mandates[agent].revoked = true;
        emit Revoked(owner, agent);
    }

    function mandateOf(address agent) external view returns (Mandate memory) {
        return _mandates[agent];
    }

    function isActive(address agent) external view returns (bool) {
        Mandate storage m = _mandates[agent];
        return m.owner != bytes32(0) && !m.revoked && m.expiry > block.timestamp;
    }

    function _check(bytes32 digest, WebAuthn.WebAuthnAuth calldata auth, bytes32 qx, bytes32 qy, bytes32 owner)
        private
    {
        if (!WebAuthn.verify(abi.encodePacked(digest), auth, qx, qy)) revert BadSignature();
        nonces[owner]++;
    }
}
