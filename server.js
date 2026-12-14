import { createApp } from './src/app.js';
import { ensureOwner } from './src/db.js';

const port = Number(process.env.PORT ?? 3000);

// On a host (Render etc.) `npm run seed` may not run, so create the owner from
// OWNER_PASS on first boot. Locally the same rule applies; without OWNER_PASS
// nothing is created and the login page says what to do.
ensureOwner();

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
