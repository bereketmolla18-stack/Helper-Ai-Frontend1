import { app } from './app.js';
import { config } from './config.js';

app.listen(config.port, () => console.log(`Helper server: http://localhost:${config.port}`));
