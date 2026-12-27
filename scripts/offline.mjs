import { buildOffline } from '../packages/sloy/offline.mjs'
const { hash, files } = buildOffline(process.argv[2])
console.log('Offline cache', hash, files.length, 'files')
