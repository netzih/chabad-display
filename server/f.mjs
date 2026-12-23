import fs from 'fs';
import { buildFeed } from './src/feed.js';
const cfg = JSON.parse(fs.readFileSync('config.example.json','utf8'));
for (const at of [process.argv[2] || new Date().toISOString()]) {
  const f = await buildFeed(cfg, new Date(at));
  console.log(JSON.stringify(f, null, 1));
}
