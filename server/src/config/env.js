import 'dotenv/config';

const toPort = (value, fallback) => {
  const port = Number.parseInt(value ?? '', 10);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : fallback;
};

const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: toPort(process.env.PORT, 3001),
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5174')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
});

export const isProduction = env.nodeEnv === 'production';
export default env;
