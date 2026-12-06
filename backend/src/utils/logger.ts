import winston from 'winston';
import path from 'path';

const logLevel = process.env.LOG_LEVEL || 'info';

// Use absolute paths to ensure logs go to THIS project's directory
const logsDir = path.resolve(__dirname, '../../logs');

export const logger = winston.createLogger({
  level: logLevel,
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.json()
  ),
  defaultMeta: { service: 'hermes-backend' },
  // Log files only off Render. On Render the log goes to its log stream alone, which it keeps 7 days (the Privacy
  // page, /app/docs/privacy, says so), not to a file on the instance that would grow until the next deploy.
  transports: process.env.RENDER
    ? [new winston.transports.Console({ format: winston.format.printf(({ level, message, timestamp }) => `${timestamp} ${level}: ${message}`) })]
    : [
        new winston.transports.File({
          filename: path.join(logsDir, 'error.log'),
          level: 'error'
        }),
        new winston.transports.File({
          filename: path.join(logsDir, 'combined.log')
        }),
      ],
});

// Console logging for development with filtering
if (process.env.NODE_ENV !== 'production' && !process.env.RENDER) {
  logger.add(
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format((info) => {
          // Only log if it's specifically from hermes-backend
          if (info.service === 'hermes-backend') {
            return info;
          }
          return false;
        })(),
        winston.format.colorize(),
        winston.format.printf(({ level, message, timestamp }) => {
          return `[HERMES] ${timestamp} ${level}: ${message}`;
        })
      ),
    })
  );
}

export default logger;
