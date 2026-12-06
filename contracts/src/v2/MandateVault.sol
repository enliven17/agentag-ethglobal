// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Digests} from "./Digests.sol";
import {IPQVerifier} from "./IPQVerifier.sol";
import {OwnerRegistry} from "./OwnerRegistry.sol";

/// @notice Agent-signed ETH payments constrained by owner-signed mandates.
contract MandateVault is ReentrancyGuard {
    struct Mandate {
        bytes32 ownerId;
        bytes32 nameNode;
        uint128 cap;
        uint64 expiry;
        bool revoked;
        uint128 spent;
    }

    IPQVerifier public immutable verifier;
    OwnerRegistry public immutable registry;
    mapping(bytes32 => uint256) public nonces;
    mapping(bytes32 agentId => mapping(uint256 payNonce => bool)) public usedPay;
    mapping(bytes32 => uint256) private _balances;
    mapping(bytes32 => bytes32) private _boundOwner;
    mapping(bytes32 => Mandate) private _mandates;
    mapping(bytes32 => uint256) private _epochs;
    mapping(bytes32 agentId => mapping(bytes32 merchantId => uint256 epoch)) private _allowed;

    event Deposited(bytes32 indexed agentId, uint256 amount);
    event AgentBound(bytes32 indexed agentId, bytes32 indexed ownerId);
    event Issued(
        bytes32 indexed ownerId,
        bytes32 indexed agentId,
        bytes32 nameNode,
        uint128 cap,
        uint64 expiry,
        bytes32[] merchantIds
    );
    event MandateRevoked(bytes32 indexed ownerId, bytes32 indexed agentId);
    event Paid(bytes32 indexed agentId, bytes32 indexed merchantId, uint128 amount, uint256 payNonce);
    event AgentWithdrawn(bytes32 indexed ownerId, bytes32 indexed agentId, address indexed to, uint256 amount);

    error InvalidConfig();
    error InvalidOwner();
    error InvalidRecipient();
    error AlreadyBound();
    error NotBoundOwner();
    error BadSignature();
    error NonceUsed();
    error NoMandate();
    error Revoked();
    error Expired();
    error OwnerNotActive();
    error MerchantNotAllowed();
    error MerchantNotActive();
    error OverCap();
    error InsufficientBalance();
    error TransferFailed();

    constructor(IPQVerifier verifier_, OwnerRegistry registry_) {
        if (address(verifier_) == address(0) || address(registry_) == address(0)) revert InvalidConfig();
        verifier = verifier_;
        registry = registry_;
    }

    function deposit(bytes32 agentId) external payable {
        _balances[agentId] += msg.value;
        emit Deposited(agentId, msg.value);
    }

    function bindAgent(bytes32 agentId, bytes32 ownerId, bytes calldata sig) external {
        if (_boundOwner[agentId] != bytes32(0)) revert AlreadyBound();
        if (ownerId == bytes32(0)) revert InvalidOwner();
        _verify(Digests.BIND_AGENT, agentId, 0, abi.encode(ownerId), sig);
        _boundOwner[agentId] = ownerId;
        emit AgentBound(agentId, ownerId);
    }

    function issue(
        bytes32 ownerId,
        bytes32 agentId,
        bytes32 nameNode,
        uint128 cap,
        uint64 expiry,
        bytes32[] calldata merchantIds,
        bytes calldata sig
    ) external {
        if (!registry.isActiveOwner(ownerId)) revert OwnerNotActive();
        _requireOwner(ownerId, agentId);
        if (expiry <= block.timestamp) revert Expired();
        _verify(Digests.ISSUE, ownerId, nonces[ownerId], abi.encode(agentId, nameNode, cap, expiry, merchantIds), sig);
        nonces[ownerId]++;
        _mandates[agentId] = Mandate(ownerId, nameNode, cap, expiry, false, 0);
        // Advancing the epoch invalidates the previous list without a clearing loop.
        uint256 epoch = ++_epochs[agentId];
        for (uint256 i; i < merchantIds.length; ++i) {
            _allowed[agentId][merchantIds[i]] = epoch;
        }
        emit Issued(ownerId, agentId, nameNode, cap, expiry, merchantIds);
    }

    function revoke(bytes32 ownerId, bytes32 agentId, bytes calldata sig) external {
        _requireOwner(ownerId, agentId);
        Mandate storage mandate = _mandates[agentId];
        if (mandate.ownerId == bytes32(0)) revert NoMandate();
        _verify(Digests.REVOKE, ownerId, nonces[ownerId], abi.encode(agentId), sig);
        nonces[ownerId]++;
        mandate.revoked = true;
        emit MandateRevoked(ownerId, agentId);
    }

    function pay(bytes32 agentId, bytes32 merchantId, uint128 amount, uint256 payNonce, bytes calldata sig)
        external
        nonReentrant
    {
        if (usedPay[agentId][payNonce]) revert NonceUsed();
        Mandate storage mandate = _mandates[agentId];
        if (mandate.ownerId == bytes32(0)) revert NoMandate();
        if (mandate.revoked) revert Revoked();
        if (block.timestamp >= mandate.expiry) revert Expired();
        if (!registry.isActiveOwner(mandate.ownerId)) revert OwnerNotActive();
        if (!isAllowed(agentId, merchantId)) revert MerchantNotAllowed();
        if (!registry.isActiveMerchant(merchantId)) revert MerchantNotActive();
        // Widen before adding so an exhausted uint128 cap returns OverCap.
        uint256 spent = uint256(mandate.spent) + amount;
        if (spent > mandate.cap) revert OverCap();
        if (_balances[agentId] < amount) revert InsufficientBalance();
        _verify(Digests.PAY, agentId, payNonce, abi.encode(merchantId, amount), sig);
        usedPay[agentId][payNonce] = true;
        mandate.spent = uint128(spent);
        _balances[agentId] -= amount;
        (bool sent,) = registry.merchantPayTo(merchantId).call{value: amount}("");
        if (!sent) revert TransferFailed();
        emit Paid(agentId, merchantId, amount, payNonce);
    }

    function withdrawAgent(bytes32 ownerId, bytes32 agentId, address to, uint256 amount, bytes calldata sig)
        external
        nonReentrant
    {
        _requireOwner(ownerId, agentId);
        if (to == address(0)) revert InvalidRecipient();
        if (_balances[agentId] < amount) revert InsufficientBalance();
        _verify(Digests.WITHDRAW_AGENT, ownerId, nonces[ownerId], abi.encode(agentId, to, amount), sig);
        nonces[ownerId]++;
        _balances[agentId] -= amount;
        (bool sent,) = to.call{value: amount}("");
        if (!sent) revert TransferFailed();
        emit AgentWithdrawn(ownerId, agentId, to, amount);
    }

    function balanceOf(bytes32 agentId) external view returns (uint256) {
        return _balances[agentId];
    }

    function mandateOf(bytes32 agentId)
        external
        view
        returns (bytes32 ownerId, bytes32 nameNode, uint128 cap, uint64 expiry, bool revoked, uint128 spent)
    {
        Mandate storage mandate = _mandates[agentId];
        return (mandate.ownerId, mandate.nameNode, mandate.cap, mandate.expiry, mandate.revoked, mandate.spent);
    }

    function isAllowed(bytes32 agentId, bytes32 merchantId) public view returns (bool) {
        uint256 epoch = _epochs[agentId];
        return epoch != 0 && _allowed[agentId][merchantId] == epoch;
    }

    function boundOwnerOf(bytes32 agentId) external view returns (bytes32) {
        return _boundOwner[agentId];
    }

    function _requireOwner(bytes32 ownerId, bytes32 agentId) private view {
        if (ownerId == bytes32(0) || _boundOwner[agentId] != ownerId) revert NotBoundOwner();
    }

    function _verify(bytes32 action, bytes32 signer, uint256 nonce, bytes memory fields, bytes calldata sig)
        private
        view
    {
        if (!verifier.verify(signer, Digests.digest(block.chainid, address(this), action, signer, nonce, fields), sig))
        {
            revert BadSignature();
        }
    }
}
