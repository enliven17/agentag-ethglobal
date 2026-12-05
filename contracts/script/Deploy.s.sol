// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script} from "forge-std/Script.sol";
import {AgentMandate} from "../src/AgentMandate.sol";

contract Deploy is Script {
    function run() external returns (AgentMandate m) {
        vm.startBroadcast();
        m = new AgentMandate();
        vm.stopBroadcast();
    }
}
