// npm run seed — fills data/app.db with the demo community (see server/seedData.js).
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seedDemo } from './seedData.js';

if (await seedDemo()) {
  console.log('데모 데이터를 만들었어요.');
  for (const a of DEMO_ACCOUNTS) console.log(`  ${a.role}  ${a.username} / ${DEMO_PASSWORD}`);
} else {
  console.log('데모 데이터가 이미 있어요. 다시 만들려면 서버를 끄고 data 폴더를 지운 뒤 실행하세요.');
}
