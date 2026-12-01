import { createApplication } from './src/app.js';
import { readConfig } from './src/config.js';

const config = readConfig();
const { app } = await createApplication(config);

app.listen(config.port, () => {
  console.log(`Media catalog running at http://localhost:${config.port}`);
});
