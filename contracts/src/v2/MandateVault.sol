// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Digests} from "./Digests.sol";
import {IPQVerifier} from "./IPQVerifier.sol";
import {OwnerRegistry} from "./OwnerRegistry.sol";

/// @notice Owner mandates constrain both one-shot payments and agent-signed tab escrows.
///
/// Two kinds of signature. ML-DSA-87 carries authority: the owner issues and revokes mandates and takes
/// money out, the agent agrees to its owner. A secp256k1 session key named in the mandate signs the
/// frequent, small things: tabs, vouchers and one-shot payments. Whoever breaks or steals it can still only
/// pay merchants on the mandate, up to its cap and the owner's daily limit, until the owner revokes it.
contract MandateVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Mandate {
        bytes32 ownerId;
        bytes32 nameNode;
        uint128 cap;
        uint128 spent;
        uint64 expiry;
        uint32 epoch;
        bool revoked;
        address sessionKey;
    }

    struct Tab {
        bytes32 agentId;
        bytes32 merchantId;
        uint128 amount;
        uint64 expiry;
        uint32 epoch;
        bool settled;
        // vouchers stay valid for the key that opened the tab, even after the owner names a new one
        address sessionKey;
    }

    IPQVerifier public immutable verifier;
    OwnerRegistry public immutable registry;
    IERC20 public immutable asset;
    uint64 public immutable maxTabTtl;
    mapping(bytes32 => uint256) public nonces;
    mapping(bytes32 agentId => mapping(uint256 payNonce => bool)) public usedPay;
    mapping(bytes32 agentId => mapping(uint256 tabNonce => bool)) public usedTab;
    mapping(bytes32 => uint256) private _balances;
    mapping(bytes32 => bytes32) private _boundOwner;
    mapping(bytes32 => Mandate) private _mandates;
    mapping(bytes32 => Tab) private _tabs;
    mapping(bytes32 agentId => mapping(uint32 epoch => mapping(bytes32 merchantId => bool))) private _allowed;
    // Settlement honors the approved recipient at open even if the merchant is later suspended.
    mapping(bytes32 => address) private _tabPayTo;

    event Deposited(bytes32 indexed agentId, uint256 amount);
    event AgentBound(bytes32 indexed agentId, bytes32 indexed ownerId);
    event Issued(
        bytes32 indexed ownerId, bytes32 indexed agentId, uint32 epoch, uint128 cap, uint64 expiry, address sessionKey
    );
    event Revoked(bytes32 indexed agentId);
    event Paid(bytes32 indexed agentId, bytes32 indexed merchantId, uint128 amount, uint256 payNonce);
    event AgentWithdrawn(bytes32 indexed ownerId, bytes32 indexed agentId, address indexed to, uint256 amount);
    event TabOpened(
        bytes32 indexed tabId, bytes32 indexed agentId, bytes32 indexed merchantId, uint128 amount, uint64 expiry
    );
    event TabClosed(bytes32 indexed tabId, uint128 paid, uint128 refunded);

    error InvalidConfig();
    error InvalidOwner();
    error InvalidRecipient();
    error AlreadyBound();
    error AgentTaken();
    error NotOwner();
    error KeyNotRegistered();
    error BadSignature();
    error NonceUsed();
    error NoMandate();
    error RevokedMandate();
    error Expired();
    error OwnerNotActive();
    error MerchantNotAllowed();
    error OverCap();
    error InsufficientBalance();
    error InvalidSessionKey();
    error MandateInactive();
    error TabTooLong();
    error TabNonceUsed();
    error TabSettled();
    error TabExpired();
    error TabNotExpired();
    error OverTab();
    error TabNotFound();

    constructor(IPQVerifier verifier_, OwnerRegistry registry_, uint64 maxTabTtl_) {
        if (address(verifier_) == address(0) || address(registry_) == address(0) || maxTabTtl_ == 0) {
            revert InvalidConfig();
        }
        verifier = verifier_;
        registry = registry_;
        asset = registry_.asset();
        maxTabTtl = maxTabTtl_;
    }

    function deposit(bytes32 agentId, uint256 amount) external nonReentrant {
        _balances[agentId] += amount;
        emit Deposited(agentId, amount);
        asset.safeTransferFrom(msg.sender, address(this), amount);
    }

    function bindAgent(bytes32 agentId, bytes32 ownerId, bytes calldata sig) external {
        if (_boundOwner[agentId] != bytes32(0)) revert AlreadyBound();
        _bind(agentId, ownerId, sig);
    }

    function issue(
        bytes32 ownerId,
        bytes32 agentId,
        bytes32 nameNode,
        uint128 cap,
        uint64 expiry,
        bytes32[] calldata merchantIds,
        address sessionKey,
        bytes calldata ownerSig,
        bytes calldata agentBindSig
    ) external {
        if (!registry.isActiveOwner(ownerId)) revert OwnerNotActive();
        if (!verifier.isRegistered(agentId)) revert KeyNotRegistered();
        bytes32 bound = _boundOwner[agentId];
        if (bound != bytes32(0) && bound != ownerId) revert AgentTaken();
        if (expiry <= block.timestamp) revert Expired();
        if (sessionKey == address(0)) revert InvalidSessionKey();
        _verify(
            Digests.ISSUE,
            ownerId,
            nonces[ownerId],
            abi.encode(agentId, nameNode, cap, expiry, merchantIds, sessionKey),
            ownerSig
        );
        if (bound == bytes32(0)) _bind(agentId, ownerId, agentBindSig);
        nonces[ownerId]++;
        // Epochs invalidate old allowlists without clearing storage or mutating open tabs.
        uint32 epoch = _mandates[agentId].epoch + 1;
        _mandates[agentId] = Mandate(ownerId, nameNode, cap, 0, expiry, epoch, false, sessionKey);
        for (uint256 i; i < merchantIds.length; ++i) {
            _allowed[agentId][epoch][merchantIds[i]] = true;
        }
        emit Issued(ownerId, agentId, epoch, cap, expiry, sessionKey);
    }

    function revoke(bytes32 ownerId, bytes32 agentId, bytes calldata sig) external {
        _requireOwner(ownerId, agentId);
        if (_mandates[agentId].epoch == 0) revert NoMandate();
        _verify(Digests.REVOKE, ownerId, nonces[ownerId], abi.encode(agentId), sig);
        nonces[ownerId]++;
        _mandates[agentId].revoked = true;
        emit Revoked(agentId);
    }

    function withdraw(bytes32 ownerId, bytes32 agentId, address to, uint256 amount, bytes calldata sig)
        external
        nonReentrant
    {
        _withdraw(ownerId, agentId, to, amount, sig);
    }

    /// @notice Compatibility entry point for the live demo.
    function withdrawAgent(bytes32 ownerId, bytes32 agentId, address to, uint256 amount, bytes calldata sig)
        external
        nonReentrant
    {
        _withdraw(ownerId, agentId, to, amount, sig);
    }

    function pay(bytes32 agentId, bytes32 merchantId, uint128 amount, uint256 payNonce, bytes calldata sig)
        external
        nonReentrant
    {
        if (usedPay[agentId][payNonce]) revert NonceUsed();
        Mandate storage mandate = _mandates[agentId];
        if (mandate.epoch == 0) revert NoMandate();
        if (mandate.revoked) revert RevokedMandate();
        if (block.timestamp >= mandate.expiry) revert Expired();
        if (!registry.isActiveOwner(mandate.ownerId)) revert OwnerNotActive();
        if (!isAllowed(agentId, merchantId)) revert MerchantNotAllowed();
        address payTo = registry.merchantPayTo(merchantId);
        uint256 spent = uint256(mandate.spent) + amount;
        if (spent > mandate.cap) revert OverCap();
        if (_balances[agentId] < amount) revert InsufficientBalance();
        _verifySession(mandate.sessionKey, Digests.PAY, agentId, payNonce, abi.encode(merchantId, amount), sig);
        registry.charge(mandate.ownerId, merchantId, amount);
        usedPay[agentId][payNonce] = true;
        mandate.spent = uint128(spent);
        _balances[agentId] -= amount;
        _send(payTo, amount);
        registry.recordPaid(mandate.ownerId, merchantId, amount);
        emit Paid(agentId, merchantId, amount, payNonce);
    }

    function openTab(
        bytes32 agentId,
        uint256 tabNonce,
        bytes32 merchantId,
        uint128 amount,
        uint64 expiry,
        bytes calldata sessionSig
    ) external nonReentrant returns (bytes32 tabId) {
        Mandate storage mandate = _mandates[agentId];
        if (mandate.epoch == 0 || mandate.revoked || block.timestamp >= mandate.expiry) revert MandateInactive();
        if (!isAllowed(agentId, merchantId)) revert MerchantNotAllowed();
        address payTo = registry.merchantPayTo(merchantId);
        if (expiry <= block.timestamp || uint256(expiry) > block.timestamp + maxTabTtl || expiry > mandate.expiry) {
            revert TabTooLong();
        }
        uint256 spent = uint256(mandate.spent) + amount;
        if (spent > mandate.cap) revert OverCap();
        if (_balances[agentId] < amount) revert InsufficientBalance();
        if (usedTab[agentId][tabNonce]) revert TabNonceUsed();
        _verifySession(
            mandate.sessionKey, Digests.OPEN_TAB, agentId, tabNonce, abi.encode(merchantId, amount, expiry), sessionSig
        );
        registry.charge(mandate.ownerId, merchantId, amount);
        tabId = Digests.tabId(agentId, tabNonce);
        usedTab[agentId][tabNonce] = true;
        mandate.spent = uint128(spent);
        _balances[agentId] -= amount;
        _tabs[tabId] = Tab(agentId, merchantId, amount, expiry, mandate.epoch, false, mandate.sessionKey);
        _tabPayTo[tabId] = payTo;
        emit TabOpened(tabId, agentId, merchantId, amount, expiry);
    }

    function closeTab(bytes32 tabId, uint128 cumulative, bytes calldata voucherSig) external nonReentrant {
        Tab storage tab = _unsettled(tabId);
        if (block.timestamp > tab.expiry) revert TabExpired();
        if (cumulative > tab.amount) revert OverTab();
        _verifySession(tab.sessionKey, Digests.VOUCHER, tab.agentId, 0, abi.encode(tabId, cumulative), voucherSig);
        tab.settled = true;
        uint128 refund = tab.amount - cumulative;
        _refund(tab, refund);
        // Accounting precedes value transfer; a failed recipient rolls the entire close back.
        registry.recordPaid(_boundOwner[tab.agentId], tab.merchantId, cumulative);
        emit TabClosed(tabId, cumulative, refund);
        if (cumulative != 0) _send(_tabPayTo[tabId], cumulative);
    }

    function refundTab(bytes32 tabId) external nonReentrant {
        Tab storage tab = _unsettled(tabId);
        if (block.timestamp <= tab.expiry) revert TabNotExpired();
        tab.settled = true;
        _refund(tab, tab.amount);
        emit TabClosed(tabId, 0, tab.amount);
    }

    function balanceOf(bytes32 agentId) external view returns (uint256) {
        return _balances[agentId];
    }

    function mandateOf(bytes32 agentId) external view returns (Mandate memory) {
        return _mandates[agentId];
    }

    function tabs(bytes32 tabId) external view returns (Tab memory) {
        return _tabs[tabId];
    }

    function boundOwnerOf(bytes32 agentId) external view returns (bytes32) {
        return _boundOwner[agentId];
    }

    function isAllowed(bytes32 agentId, bytes32 merchantId) public view returns (bool) {
        return _allowed[agentId][_mandates[agentId].epoch][merchantId];
    }

    function _refund(Tab storage tab, uint128 refund) private {
        _balances[tab.agentId] += refund;
        Mandate storage mandate = _mandates[tab.agentId];
        // An old escrow must never consume the new epoch's budget when refunded.
        if (tab.epoch == mandate.epoch) mandate.spent -= refund < mandate.spent ? refund : mandate.spent;
    }

    function _unsettled(bytes32 tabId) private view returns (Tab storage tab) {
        tab = _tabs[tabId];
        if (tab.expiry == 0) revert TabNotFound();
        if (tab.settled) revert TabSettled();
    }

    function _bind(bytes32 agentId, bytes32 ownerId, bytes calldata sig) private {
        if (ownerId == bytes32(0)) revert InvalidOwner();
        if (!verifier.isRegistered(agentId)) revert KeyNotRegistered();
        _verify(Digests.BIND_AGENT, agentId, 0, abi.encode(ownerId), sig);
        _boundOwner[agentId] = ownerId;
        emit AgentBound(agentId, ownerId);
    }

    function _withdraw(bytes32 ownerId, bytes32 agentId, address to, uint256 amount, bytes calldata sig) private {
        _requireOwner(ownerId, agentId);
        if (to == address(0)) revert InvalidRecipient();
        if (_balances[agentId] < amount) revert InsufficientBalance();
        _verify(Digests.WITHDRAW_AGENT, ownerId, nonces[ownerId], abi.encode(agentId, to, amount), sig);
        nonces[ownerId]++;
        _balances[agentId] -= amount;
        emit AgentWithdrawn(ownerId, agentId, to, amount);
        _send(to, amount);
    }

    function _requireOwner(bytes32 ownerId, bytes32 agentId) private view {
        if (ownerId == bytes32(0) || _boundOwner[agentId] != ownerId) revert NotOwner();
    }

    function _send(address to, uint256 amount) private {
        asset.safeTransfer(to, amount);
    }

    /// @dev The digest already names the chain, this vault, the action and the agent, so it is signed as is.
    function _verifySession(
        address key,
        bytes32 action,
        bytes32 agentId,
        uint256 nonce,
        bytes memory fields,
        bytes calldata sig
    ) private view {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(
            Digests.digest(block.chainid, address(this), action, agentId, nonce, fields), sig
        );
        if (err != ECDSA.RecoverError.NoError || signer != key) revert BadSignature();
    }

    function _verify(bytes32 action, bytes32 signer, uint256 nonce, bytes memory fields, bytes calldata sig)
        private
        view
    {
        if (!verifier.verify(signer, Digests.digest(block.chainid, address(this), action, signer, nonce, fields), sig)) revert BadSignature();
    }
}
