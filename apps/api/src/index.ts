import { createApi } from './app.ts';

const port = Number(process.env.PORT ?? (process.env.NODE_ENV === 'production' ? 3000 : 3001));
const { app } = createApi({ inviteCode: '' });

app.listen({ port, hostname: '0.0.0.0' });

console.log(`🧵 StitchGrid API ready`);
console.log(`   API      http://0.0.0.0:${port}/api/health`);
console.log(`   Docs     http://0.0.0.0:${port}/docs`);
