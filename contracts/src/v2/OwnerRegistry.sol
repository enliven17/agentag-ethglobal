// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Digests} from "./Digests.sol";
import {IPQVerifier} from "./IPQVerifier.sol";

/// @notice Bonded owners, merchant reports and per-owner trust limits, authorized by ML-DSA.
contract OwnerRegistry is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Active,
        Unbonding,
        PendingBan,
        Appealed,
        Banned,
        Withdrawn
    }

    struct Config {
        uint128 minBond;
        uint128 merchantBond;
        uint128 reportPenalty;
        uint64 unbondDelay;
        uint64 challengeWindow;
        uint8 banThreshold;
        uint64 tier1Age;
        uint32 tier1Tabs;
        uint128[3] tierDailyLimit;
    }

    struct Owner {
        uint128 bond;
        uint64 joinedAt;
        uint64 unbondAt;
        uint64 banAt;
        Status status;
        bool attested;
        uint32 paidTabs;
        uint32 distinctMerchants;
        uint64 day;
        uint128 spentToday;
    }

    struct Merchant {
        address payTo;
        bytes32 hostHash;
        uint128 bond;
        bool enrolled;
        bool active;
    }

    IPQVerifier public immutable verifier;
    /// @notice Every bond and payment is in this token. It must move exactly the amount asked (USDC does).
    IERC20 public immutable asset;
    bytes32 public immutable governorId;
    address public immutable deployer;
    uint128 public immutable minBond;
    uint128 public immutable merchantBond;
    uint128 public immutable reportPenalty;
    uint64 public immutable unbondDelay;
    uint64 public immutable challengeWindow;
    uint8 public immutable banThreshold;
    uint64 public immutable tier1Age;
    uint32 public immutable tier1Tabs;
    uint128[3] public tierDailyLimit;
    address public vault;

    mapping(bytes32 => Owner) private _owners;
    mapping(bytes32 => Merchant) private _merchants;
    mapping(bytes32 => uint256) public nonces;
    mapping(address => uint256) public credits;
    mapping(bytes32 ownerId => mapping(bytes32 merchantId => bool)) public reported;
    mapping(bytes32 ownerId => bytes32[]) private _reporters;
    mapping(bytes32 ownerId => mapping(bytes32 merchantId => bool)) private _paidMerchant;
    mapping(bytes32 => bool) public attesters;
    mapping(bytes32 => bytes32) public nullifierOf;
    mapping(bytes32 => bool) public nullifierBanned;
    mapping(bytes32 => bytes32) private _nullifierOwner;

    error InvalidConfig();
    error InvalidPayTo();
    error InvalidNullifier();
    error KeyNotRegistered();
    error BadSignature();
    error BondTooLow();
    error BondTooLarge();
    error AlreadyEnrolled();
    error WrongStatus(Status have);
    error TooEarly();
    error VaultSet();
    error NotDeployer();
    error NoMerchant();
    error MerchantInactive();
    error OwnerNotActive();
    error AlreadyReported();
    error WindowOpen();
    error WindowClosed();
    error NotVault();
    error OverTierLimit(uint128 left);
    error AttesterInactive();
    error NullifierBanned();
    error NullifierTaken();
    error NoCredit();

    event Enrolled(bytes32 indexed ownerId, uint128 bond);
    event StatusChanged(bytes32 indexed ownerId, Status status);
    event BondToppedUp(bytes32 indexed ownerId, uint128 amount);
    event UnbondRequested(bytes32 indexed ownerId, uint64 unbondAt);
    event BondWithdrawn(bytes32 indexed ownerId, address indexed to, uint128 amount);
    event VaultChanged(address indexed vault);
    event MerchantEnrolled(bytes32 indexed merchantId, address indexed payTo, bytes32 hostHash, uint128 bond);
    event MerchantChanged(bytes32 indexed merchantId, bool active);
    event Reported(bytes32 indexed ownerId, bytes32 indexed merchantId, bytes32 reasonHash);
    event BanPending(bytes32 indexed ownerId, uint64 banAt);
    event AppealResolved(bytes32 indexed ownerId, bool upheld);
    event ReporterPenalized(bytes32 indexed ownerId, bytes32 indexed merchantId, uint128 amount);
    event ReportsCleared(bytes32 indexed ownerId);
    event Slashed(bytes32 indexed ownerId, uint128 amount);
    event Credited(bytes32 indexed ownerId, address indexed payTo, uint256 amount);
    event Claimed(address indexed payTo, uint256 amount);
    event Charged(bytes32 indexed ownerId, bytes32 indexed merchantId, uint128 amount, uint64 day);
    event PaidRecorded(bytes32 indexed ownerId, bytes32 indexed merchantId, uint128 paid);
    event AttesterChanged(bytes32 indexed attesterId, bool active);
    event Attested(bytes32 indexed attesterId, bytes32 indexed ownerId, bytes32 indexed nullifier);
    event NullifierMarkedBanned(bytes32 indexed nullifier);

    constructor(IPQVerifier verifier_, bytes32 governorId_, Config memory cfg, IERC20 asset_) {
        if (
            address(verifier_) == address(0) || address(asset_).code.length == 0 || governorId_ == bytes32(0)
                || cfg.minBond == 0 || cfg.merchantBond == 0 || cfg.banThreshold == 0
        ) revert InvalidConfig();
        if (!verifier_.isRegistered(governorId_)) revert KeyNotRegistered();
        verifier = verifier_;
        asset = asset_;
        governorId = governorId_;
        deployer = msg.sender;
        minBond = cfg.minBond;
        merchantBond = cfg.merchantBond;
        reportPenalty = cfg.reportPenalty;
        unbondDelay = cfg.unbondDelay;
        challengeWindow = cfg.challengeWindow;
        banThreshold = cfg.banThreshold;
        tier1Age = cfg.tier1Age;
        tier1Tabs = cfg.tier1Tabs;
        tierDailyLimit = cfg.tierDailyLimit;
    }

    function setVault(address vault_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (vault != address(0)) revert VaultSet();
        if (vault_ == address(0)) revert InvalidConfig();
        vault = vault_;
        emit VaultChanged(vault_);
    }

    function owners(bytes32 ownerId) external view returns (Owner memory) {
        return _owners[ownerId];
    }

    function merchants(bytes32 merchantId) external view returns (Merchant memory) {
        return _merchants[merchantId];
    }

    function ownerStatus(bytes32 ownerId) public view returns (Status) {
        return _owners[ownerId].status;
    }

    function statusOf(bytes32 ownerId) external view returns (Status) {
        return ownerStatus(ownerId);
    }

    function isActiveOwner(bytes32 ownerId) external view returns (bool) {
        return ownerStatus(ownerId) == Status.Active;
    }

    function bondOf(bytes32 ownerId) external view returns (uint128) {
        return _owners[ownerId].bond;
    }

    function reportersOf(bytes32 ownerId) external view returns (bytes32[] memory) {
        return _reporters[ownerId];
    }

    function enroll(bytes32 ownerId, uint128 bond, bytes calldata sig) external nonReentrant {
        if (_owners[ownerId].status != Status.None) revert AlreadyEnrolled();
        if (bond < minBond) revert BondTooLow();
        if (!verifier.isRegistered(ownerId)) revert KeyNotRegistered();
        _verify(Digests.ENROLL, ownerId, 0, "", sig);
        Owner storage o = _owners[ownerId];
        o.bond = bond;
        o.joinedAt = uint64(block.timestamp);
        _status(ownerId, Status.Active);
        emit Enrolled(ownerId, bond);
        asset.safeTransferFrom(msg.sender, address(this), bond);
    }

    function topUp(bytes32 ownerId, uint128 amount) external nonReentrant {
        Owner storage o = _owners[ownerId];
        if (o.status == Status.None || o.status == Status.Banned || o.status == Status.Withdrawn) {
            revert WrongStatus(o.status);
        }
        if (amount == 0) revert BondTooLow();
        o.bond = _asBond(uint256(o.bond) + amount);
        emit BondToppedUp(ownerId, amount);
        asset.safeTransferFrom(msg.sender, address(this), amount);
    }

    function requestUnbond(bytes32 ownerId, bytes calldata sig) external {
        // Authenticate first so an old signature cannot be replayed across states.
        _verifyNonce(Digests.UNBOND, ownerId, "", sig);
        Owner storage o = _owners[ownerId];
        if (o.status != Status.Active) revert WrongStatus(o.status);
        o.unbondAt = uint64(block.timestamp + unbondDelay);
        _status(ownerId, Status.Unbonding);
        emit UnbondRequested(ownerId, o.unbondAt);
    }

    function withdrawBond(bytes32 ownerId, address to, bytes calldata sig) external nonReentrant {
        Owner storage o = _owners[ownerId];
        if (o.status != Status.Unbonding) revert WrongStatus(o.status);
        if (block.timestamp < o.unbondAt) revert TooEarly();
        if (to == address(0)) revert InvalidPayTo();
        _verifyNonce(Digests.WITHDRAW_BOND, ownerId, abi.encode(to), sig);
        uint128 amount = o.bond;
        o.bond = 0;
        _status(ownerId, Status.Withdrawn);
        emit BondWithdrawn(ownerId, to, amount);
        asset.safeTransfer(to, amount);
    }

    function enrollMerchant(bytes32 merchantId, address payTo, bytes32 hostHash, uint128 bond, bytes calldata sig)
        external
        nonReentrant
    {
        if (_merchants[merchantId].enrolled) revert AlreadyEnrolled();
        if (bond < merchantBond) revert BondTooLow();
        if (payTo == address(0)) revert InvalidPayTo();
        if (!verifier.isRegistered(merchantId)) revert KeyNotRegistered();
        _verify(Digests.MERCHANT_ENROLL, merchantId, 0, abi.encode(payTo, hostHash), sig);
        _merchants[merchantId] = Merchant(payTo, hostHash, bond, true, false);
        emit MerchantEnrolled(merchantId, payTo, hostHash, bond);
        emit MerchantChanged(merchantId, false);
        asset.safeTransferFrom(msg.sender, address(this), bond);
    }

    function approveMerchant(bytes32 merchantId, bool active, bytes calldata governorSig) external {
        if (!_merchants[merchantId].enrolled) revert NoMerchant();
        _verifyNonce(Digests.APPROVE_MERCHANT, governorId, abi.encode(merchantId, active), governorSig);
        _merchants[merchantId].active = active;
        emit MerchantChanged(merchantId, active);
    }

    function isActiveMerchant(bytes32 merchantId) public view returns (bool) {
        Merchant storage m = _merchants[merchantId];
        return m.enrolled && m.active && m.bond >= merchantBond;
    }

    function merchantPayTo(bytes32 merchantId) external view returns (address) {
        if (!isActiveMerchant(merchantId)) revert MerchantInactive();
        return _merchants[merchantId].payTo;
    }

    function report(bytes32 merchantId, bytes32 ownerId, bytes32 reasonHash, bytes calldata sig) external {
        if (!isActiveMerchant(merchantId)) revert MerchantInactive();
        Owner storage o = _owners[ownerId];
        if (o.status != Status.Active && o.status != Status.Unbonding && o.status != Status.PendingBan) {
            revert OwnerNotActive();
        }
        if (reported[ownerId][merchantId]) revert AlreadyReported();
        _verifyNonce(Digests.REPORT, merchantId, abi.encode(ownerId, reasonHash), sig);
        reported[ownerId][merchantId] = true;
        _reporters[ownerId].push(merchantId);
        emit Reported(ownerId, merchantId, reasonHash);
        if (o.status != Status.PendingBan && _reporters[ownerId].length >= banThreshold) {
            o.banAt = uint64(block.timestamp + challengeWindow);
            _status(ownerId, Status.PendingBan);
            emit BanPending(ownerId, o.banAt);
        }
    }

    function appeal(bytes32 ownerId, bytes calldata sig) external {
        Owner storage o = _owners[ownerId];
        if (o.status != Status.PendingBan) revert WrongStatus(o.status);
        if (block.timestamp >= o.banAt) revert WindowClosed();
        _verifyNonce(Digests.APPEAL, ownerId, "", sig);
        _status(ownerId, Status.Appealed);
    }

    function resolve(bytes32 ownerId, bool upheld, bytes calldata governorSig) external {
        Owner storage o = _owners[ownerId];
        if (o.status != Status.Appealed) revert WrongStatus(o.status);
        _verifyNonce(Digests.RESOLVE, governorId, abi.encode(ownerId, upheld), governorSig);
        emit AppealResolved(ownerId, upheld);
        if (upheld) {
            _slash(ownerId);
        } else {
            bytes32[] storage reporters = _reporters[ownerId];
            uint256 bond = o.bond;
            for (uint256 i; i < reporters.length; ++i) {
                bytes32 merchantId = reporters[i];
                Merchant storage m = _merchants[merchantId];
                uint128 penalty = m.bond < reportPenalty ? m.bond : reportPenalty;
                m.bond -= penalty;
                bond += penalty;
                reported[ownerId][merchantId] = false;
                emit ReporterPenalized(ownerId, merchantId, penalty);
                emit MerchantChanged(merchantId, isActiveMerchant(merchantId));
            }
            o.bond = _asBond(bond);
            delete _reporters[ownerId];
            o.banAt = 0;
            o.unbondAt = 0;
            _status(ownerId, Status.Active);
            emit ReportsCleared(ownerId);
        }
    }

    function finalizeBan(bytes32 ownerId) external {
        Owner storage o = _owners[ownerId];
        if (o.status != Status.PendingBan) revert WrongStatus(o.status);
        if (block.timestamp < o.banAt) revert WindowOpen();
        _slash(ownerId);
    }

    /// @notice Anyone may relay a claim; the credit always pays the recorded merchant address.
    function claim(address payTo) external nonReentrant {
        uint256 amount = credits[payTo];
        if (amount == 0) revert NoCredit();
        credits[payTo] = 0;
        emit Claimed(payTo, amount);
        asset.safeTransfer(payTo, amount);
    }

    function tierOf(bytes32 ownerId) public view returns (uint8 tier, uint128 dailyLimit, uint128 spentToday) {
        Owner storage o = _owners[ownerId];
        spentToday = o.day == block.timestamp / 1 days ? o.spentToday : 0;
        if (o.status != Status.Active) return (0, 0, spentToday);
        if (block.timestamp - o.joinedAt >= tier1Age && o.distinctMerchants >= 2 && o.paidTabs >= tier1Tabs) {
            tier = o.attested || uint256(o.bond) >= uint256(minBond) * 10 ? 2 : 1;
        }
        dailyLimit = tierDailyLimit[tier];
    }

    function charge(bytes32 ownerId, bytes32 merchantId, uint128 amount) external {
        _onlyVault();
        Owner storage o = _owners[ownerId];
        if (o.status != Status.Active) revert OwnerNotActive();
        (, uint128 limit, uint128 spent) = tierOf(ownerId);
        uint128 left = spent >= limit ? 0 : limit - spent;
        if (amount > left) revert OverTierLimit(left);
        o.day = uint64(block.timestamp / 1 days);
        o.spentToday = spent + amount;
        emit Charged(ownerId, merchantId, amount, o.day);
    }

    function recordPaid(bytes32 ownerId, bytes32 merchantId, uint128 paid) external {
        _onlyVault();
        if (paid == 0) return;
        Owner storage o = _owners[ownerId];
        ++o.paidTabs;
        if (!_paidMerchant[ownerId][merchantId]) {
            _paidMerchant[ownerId][merchantId] = true;
            ++o.distinctMerchants;
        }
        emit PaidRecorded(ownerId, merchantId, paid);
    }

    function approveAttester(bytes32 attesterId, bool active, bytes calldata governorSig) external {
        if (active && !verifier.isRegistered(attesterId)) revert KeyNotRegistered();
        _verifyNonce(Digests.APPROVE_ATTESTER, governorId, abi.encode(attesterId, active), governorSig);
        attesters[attesterId] = active;
        emit AttesterChanged(attesterId, active);
    }

    function attest(bytes32 attesterId, bytes32 ownerId, bytes32 nullifier, bytes calldata sig) external {
        if (!attesters[attesterId]) revert AttesterInactive();
        if (_owners[ownerId].status != Status.Active) revert OwnerNotActive();
        if (nullifier == bytes32(0)) revert InvalidNullifier();
        if (nullifierBanned[nullifier]) revert NullifierBanned();
        bytes32 boundOwner = _nullifierOwner[nullifier];
        if (boundOwner != bytes32(0) && boundOwner != ownerId && _owners[boundOwner].status != Status.Withdrawn) {
            revert NullifierTaken();
        }
        // Keep the identity bound until withdrawal, so replacing it cannot evade a future ban.
        if (nullifierOf[ownerId] != bytes32(0) && nullifierOf[ownerId] != nullifier) revert NullifierTaken();
        _verifyNonce(Digests.ATTEST, attesterId, abi.encode(ownerId, nullifier), sig);
        _nullifierOwner[nullifier] = ownerId;
        nullifierOf[ownerId] = nullifier;
        _owners[ownerId].attested = true;
        emit Attested(attesterId, ownerId, nullifier);
    }

    function _slash(bytes32 ownerId) private {
        Owner storage o = _owners[ownerId];
        uint128 amount = o.bond;
        o.bond = 0;
        _status(ownerId, Status.Banned);
        bytes32 nullifier = nullifierOf[ownerId];
        if (nullifier != bytes32(0)) {
            nullifierBanned[nullifier] = true;
            emit NullifierMarkedBanned(nullifier);
        }
        bytes32[] storage reporters = _reporters[ownerId];
        uint256 count = reporters.length;
        uint256 share = amount / count;
        for (uint256 i; i < count; ++i) {
            address payTo = _merchants[reporters[i]].payTo;
            uint256 credit = share + (i == 0 ? amount % count : 0);
            credits[payTo] += credit;
            emit Credited(ownerId, payTo, credit);
        }
        emit Slashed(ownerId, amount);
    }

    function _status(bytes32 ownerId, Status status) private {
        _owners[ownerId].status = status;
        emit StatusChanged(ownerId, status);
    }

    function _onlyVault() private view {
        if (msg.sender != vault) revert NotVault();
    }

    function _asBond(uint256 amount) private pure returns (uint128) {
        if (amount > type(uint128).max) revert BondTooLarge();
        return uint128(amount);
    }

    function _verifyNonce(bytes32 action, bytes32 signer, bytes memory fields, bytes calldata sig) private {
        uint256 nonce = nonces[signer];
        _verify(action, signer, nonce, fields, sig);
        nonces[signer] = nonce + 1;
    }

    function _verify(bytes32 action, bytes32 signer, uint256 nonce, bytes memory fields, bytes calldata sig)
        private
        view
    {
        if (!verifier.verify(signer, Digests.digest(block.chainid, address(this), action, signer, nonce, fields), sig)) revert BadSignature();
    }
}
