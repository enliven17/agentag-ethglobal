// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

library Digests {
    bytes32 internal constant TAG = keccak256("agentag.v2");
    bytes32 internal constant ENROLL = keccak256("enroll");
    bytes32 internal constant MERCHANT_ENROLL = keccak256("merchant-enroll");
    bytes32 internal constant APPROVE_MERCHANT = keccak256("approve-merchant");
    bytes32 internal constant REPORT = keccak256("report");
    bytes32 internal constant BIND_AGENT = keccak256("bind-agent");
    bytes32 internal constant ISSUE = keccak256("issue");
    bytes32 internal constant REVOKE = keccak256("revoke");
    bytes32 internal constant WITHDRAW_AGENT = keccak256("withdraw-agent");
    bytes32 internal constant PAY = keccak256("pay");

    function digest(uint256 chainId, address target, bytes32 action, bytes32 signer, uint256 nonce, bytes memory fields)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(TAG, chainId, target, action, signer, nonce, keccak256(fields)));
    }
}
