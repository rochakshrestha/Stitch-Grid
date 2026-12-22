import { createApi } from './app.ts';

const port = Number(process.env.PORT ?? 3000);
const { app } = createApi();

app.listen(port, '0.0.0.0', () => {
  console.log(`StitchGrid API ready`);
  console.log(`   API      http://0.0.0.0:${port}/api/health`);
  console.log(`   Docs     http://0.0.0.0:${port}/docs`);
});
