import dotenv from 'dotenv';
import { startIotGateway } from './gateway/server.js';

dotenv.config();
startIotGateway();
