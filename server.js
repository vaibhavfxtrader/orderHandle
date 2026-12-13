import { createApp } from './src/app.js';

const port = Number(process.env.PORT ?? 3000);
const server = createApp();

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Start with PORT=<other> npm start`);
    process.exit(1);
  }
  throw err;
});

server.listen(port, () => {
  console.log(`Gemstone orders running at http://localhost:${port}`);
});
