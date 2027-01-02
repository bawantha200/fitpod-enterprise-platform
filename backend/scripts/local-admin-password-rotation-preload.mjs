// Top-level await applies the local-only credential before the existing
// development launcher reads .env and starts nodemon. No extra running process.
import { prepareLocalPasswordWriter } from './local-admin-password-rotation.cjs';
await prepareLocalPasswordWriter();
