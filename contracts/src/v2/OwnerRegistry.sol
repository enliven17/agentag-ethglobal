// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Digests} from "./Digests.sol";
import {IPQVerifier} from "./IPQVerifier.sol";

/// @notice Bonded owners and governor-approved merchants; anyone may relay signed actions.
/// @dev Challenge windows, appeals, unbonding, tiers and attestations are out of scope.
contract OwnerRegistry is ReentrancyGuard {
    enum Status {
        None,
        Active,
        Banned
    }

    struct Owner {
        Status status;
        uint256 bond;
        uint256 since;
        uint256 reporters;
    }

    struct Merchant {
        address payTo;
        bytes32 hostHash;
        uint256 bond;
        bool active;
        bool exists;
    }

    IPQVerifier public immutable verifier;
    bytes32 public immutable governorId;
    uint256 public immutable minBond;
    uint256 public immutable merchantBond;
    uint8 public immutable banThreshold;

    mapping(bytes32 => Owner) public owners;
    mapping(bytes32 => Merchant) public merchants;
    mapping(bytes32 => uint256) public nonces;
    mapping(address => uint256) public credits;
    mapping(bytes32 ownerId => mapping(bytes32 merchantId => bool)) public reported;
    mapping(bytes32 ownerId => bytes32[]) private _reporters;

    event Enrolled(bytes32 indexed ownerId, uint256 bond, uint256 since);
    event MerchantEnrolled(bytes32 indexed merchantId, address indexed payTo, bytes32 hostHash, uint256 bond);
    event MerchantApproved(bytes32 indexed merchantId, bool active);
    event Reported(bytes32 indexed merchantId, bytes32 indexed ownerId, bytes32 reasonHash);
    event Banned(bytes32 indexed ownerId);
    event Slashed(bytes32 indexed ownerId, uint256 amount);
    event Credited(bytes32 indexed ownerId, address indexed payTo, uint256 amount);
    event Claimed(address indexed payTo, uint256 amount);

    error InvalidConfig();
    error InvalidPayTo();
    error KeyNotRegistered();
    error AlreadyEnrolled();
    error BondTooLow();
    error BadSignature();
    error NoMerchant();
    error MerchantNotActive();
    error OwnerNotActive();
    error AlreadyReported();
    error NoCredit();
    error TransferFailed();

    constructor(
        IPQVerifier verifier_,
        bytes32 governorId_,
        uint256 minBond_,
        uint256 merchantBond_,
        uint8 banThreshold_
    ) {
        if (address(verifier_) == address(0) || governorId_ == bytes32(0) || banThreshold_ == 0) {
            revert InvalidConfig();
        }
        verifier = verifier_;
        governorId = governorId_;
        minBond = minBond_;
        merchantBond = merchantBond_;
        banThreshold = banThreshold_;
    }

    function enroll(bytes32 ownerId, bytes calldata sig) external payable {
        if (owners[ownerId].status != Status.None) revert AlreadyEnrolled();
        if (msg.value < minBond) revert BondTooLow();
        if (!verifier.isRegistered(ownerId)) revert KeyNotRegistered();
        // The once-only status transition protects the fixed enrollment nonce.
        _verify(Digests.ENROLL, ownerId, 0, "", sig);
        owners[ownerId] = Owner(Status.Active, msg.value, block.timestamp, 0);
        emit Enrolled(ownerId, msg.value, block.timestamp);
    }

    function enrollMerchant(bytes32 merchantId, address payTo, bytes32 hostHash, bytes calldata sig) external payable {
        if (merchants[merchantId].exists) revert AlreadyEnrolled();
        if (msg.value < merchantBond) revert BondTooLow();
        if (payTo == address(0)) revert InvalidPayTo();
        if (!verifier.isRegistered(merchantId)) revert KeyNotRegistered();
        _verify(Digests.MERCHANT_ENROLL, merchantId, 0, abi.encode(payTo, hostHash), sig);
        merchants[merchantId] = Merchant(payTo, hostHash, msg.value, false, true);
        emit MerchantEnrolled(merchantId, payTo, hostHash, msg.value);
    }

    function approveMerchant(bytes32 merchantId, bool active, bytes calldata sig) external {
        if (!merchants[merchantId].exists) revert NoMerchant();
        _verify(Digests.APPROVE_MERCHANT, governorId, nonces[governorId], abi.encode(merchantId, active), sig);
        nonces[governorId]++;
        merchants[merchantId].active = active;
        emit MerchantApproved(merchantId, active);
    }

    function report(bytes32 merchantId, bytes32 ownerId, bytes32 reasonHash, bytes calldata sig) external {
        if (!isActiveMerchant(merchantId)) revert MerchantNotActive();
        Owner storage owner = owners[ownerId];
        if (owner.status != Status.Active) revert OwnerNotActive();
        if (reported[ownerId][merchantId]) revert AlreadyReported();
        _verify(Digests.REPORT, merchantId, nonces[merchantId], abi.encode(ownerId, reasonHash), sig);
        nonces[merchantId]++;
        reported[ownerId][merchantId] = true;
        _reporters[ownerId].push(merchantId);
        owner.reporters++;
        emit Reported(merchantId, ownerId, reasonHash);
        if (owner.reporters == banThreshold) {
            owner.status = Status.Banned;
            emit Banned(ownerId);
            _slash(ownerId, owner);
        }
    }

    /// @notice Anyone may pay the gas; the credit always goes to its recorded payTo.
    function claim(address payTo) external nonReentrant {
        uint256 amount = credits[payTo];
        if (amount == 0) revert NoCredit();
        credits[payTo] = 0;
        (bool sent,) = payTo.call{value: amount}("");
        if (!sent) revert TransferFailed();
        emit Claimed(payTo, amount);
    }

    function statusOf(bytes32 ownerId) external view returns (Status) {
        return owners[ownerId].status;
    }

    function isActiveOwner(bytes32 ownerId) external view returns (bool) {
        return owners[ownerId].status == Status.Active;
    }

    function isActiveMerchant(bytes32 merchantId) public view returns (bool) {
        Merchant storage merchant = merchants[merchantId];
        return merchant.exists && merchant.active && merchant.bond >= merchantBond;
    }

    function merchantPayTo(bytes32 merchantId) external view returns (address) {
        return merchants[merchantId].payTo;
    }

    function bondOf(bytes32 ownerId) external view returns (uint256) {
        return owners[ownerId].bond;
    }

    function reportersOf(bytes32 ownerId) external view returns (uint256) {
        return owners[ownerId].reporters;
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

    function _slash(bytes32 ownerId, Owner storage owner) private {
        uint256 amount = owner.bond;
        owner.bond = 0;
        uint256 count = owner.reporters;
        uint256 share = amount / count;
        for (uint256 i; i < count; ++i) {
            address payTo = merchants[_reporters[ownerId][i]].payTo;
            uint256 credit = share;
            if (i == count - 1) credit += amount % count;
            credits[payTo] += credit;
            emit Credited(ownerId, payTo, credit);
        }
        emit Slashed(ownerId, amount);
    }
}
