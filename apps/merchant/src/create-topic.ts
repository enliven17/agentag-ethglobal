import { createTopic } from './hcs.ts'

console.log('HCS_TOPIC_ID=' + (await createTopic('ethglobal agent record v1')))
process.exit(0)
