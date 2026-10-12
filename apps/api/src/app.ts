import 'dotenv/config';
import express from "express";
import cors from "cors";
import AuthRouter from "./modules/auth/auth.routes.js";
import UserRouter from './modules/user/user.routes.js'
import WalletRouter from './modules/wallet/wallet.routes.js'
import ActivityRouter from './modules/activity/activity.routes.js';
import VoteRouter from './modules/vote/vote.routes.js';
import UploadRouter from './modules/upload/upload.routes.js';
import RecitationRouter from './modules/recitation/recitation.routes.js';
import { ApiError } from "./utils/api-response.js";


const app = express();
const port = process.env.PORT || 3006;

app.use(cors());
app.use(express.json());

// API Logging Middleware
app.use((req, res, next) => {
  const start = Date.now();
  console.log(`[API] --> ${req.method} ${req.url}`);
  
  if (req.body && Object.keys(req.body).length > 0) {
    const logBody = { ...req.body };
    if (logBody.password) logBody.password = '***'; // Sanitize passwords
    console.log(`[API Body]`, logBody);
  }
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`[API] <-- ${req.method} ${req.url} [${res.statusCode}] - ${duration}ms`);
  });
  
  next();
});

app.get("/", (req, res) => {
  res.json({ message: "Hello from Express + TS API!" });
});

app.use('/api/v1/auth', AuthRouter);
app.use('/api/v1/users', UserRouter);
app.use('/api/v1/wallets', WalletRouter);
app.use('/api/v1/activities', ActivityRouter);
app.use('/api/v1/votes', VoteRouter);
app.use('/api/v1/upload', UploadRouter);
app.use('/api/v1/recitations', RecitationRouter);


// Global Error Handler Middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  let statusCode = 500;
  let message = "Internal Server Error";
  let success = false;

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    message = err.message;
    success = err.success;
  } else if (err?.name === 'ZodError' && Array.isArray(err.issues)) {
    // A failed validation is the caller's problem, not a server fault -- and
    // the schemas already carry sentences written for a person. Without this
    // the raw issue array fell through the branch below and surfaced as a 500
    // reading '[{"code":"custom","message":...', which is neither the right
    // status nor readable by anyone.
    statusCode = 400;
    message = err.issues.map((i: any) => i.message).filter(Boolean).join('; ')
      || 'Some of the details sent were not valid';
  } else if (err.message) {
    message = err.message;
  }

  res.status(statusCode).json({
    statusCode,
    success,
    message,
  });
});

app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});
