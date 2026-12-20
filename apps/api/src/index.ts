import { createApi } from './app.ts';

const port = Number(process.env.PORT ?? 3001);
const { app } = createApi();

app.listen(port);

console.log(`🧵 StitchGrid API ready`);
console.log(`   API      http://localhost:${port}/api/health`);
console.log(`   Docs     http://localhost:${port}/docs`);
