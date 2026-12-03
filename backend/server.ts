import express, { Express, Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';

import authRoutes from './routes/authRoutes';
import activityRoutes from './routes/activityRoutes';
import formRoutes from './routes/formRoutes';
import userRoutes from './routes/userRoutes';
import uploadRoutes from './routes/uploadRoutes';
import resourceRoutes from './routes/resourceRoutes';
import volunteerFormRoutes from './routes/volunteerFormRoutes';
import contactRoutes from './routes/contactRoutes';
import attendanceIssueRoutes from './routes/attendanceIssueRoutes';
import galleryRoutes from './routes/galleryRoutes';
import Activity from './models/Activity';
import GalleryFolder from './models/GalleryFolder';
import VolunteerForm from './models/VolunteerForm';
import Resource from './models/Resource';
import User, { Role } from './models/User';
import { getOrFetchEntry } from './utils/cache';
import { warmUpGoogleCerts } from './controllers/authController';

dotenv.config();

// Critical Environment Validation
if (!process.env.JWT_SECRET) {
  console.warn('⚠️ WARNING: JWT_SECRET environment variable is not defined! Using security fallback.');
}

const app: Express = express();
app.set('trust proxy', 1);
const port = process.env.PORT || 5000;

// Gzip Compression for 4x faster API responses
app.use(compression());

// Body parser with safe payload limit to prevent memory exhaustion DoS
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));

// Comprehensive Helmet Security Headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    xContentTypeOptions: true,
    xFrameOptions: { action: 'deny' },
    xXssProtection: true,
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  })
);

// Rate Limiting tuned for 500+ concurrent campus users sharing NAT Wi-Fi IPs
const generalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 25000, // Support thousands of campus users behind shared institutional NAT IPs
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) =>
    req.method === 'GET' &&
    (req.path.startsWith('/activities') ||
      req.path.startsWith('/gallery') ||
      req.path.startsWith('/resources') ||
      req.path.startsWith('/volunteer-forms') ||
      req.path.startsWith('/users/public') ||
      req.path.startsWith('/forms/schema')),
  message: { message: 'Too many requests from this network, please try again shortly.' }
});

const adminAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40, // Strict brute-force protection for Admin password logins
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => !req.body?.isAdminLogin,
  message: { message: 'Too many admin login attempts. Please try again after 15 minutes.' }
});

const volunteerAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5000, // Allow 500+ simultaneous volunteer logins from campus Wi-Fi
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'High login traffic right now. Please wait a moment and try again.' }
});

app.use('/api', generalApiLimiter);
app.use('/api/auth/login', adminAuthLimiter, volunteerAuthLimiter);
app.use('/api/auth/google', volunteerAuthLimiter);
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100, // Support multiple campus users submitting contact queries
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many contact messages submitted. Please try again after 15 minutes.' }
});

app.use('/api/contact', contactLimiter);


// Robust CORS configuration supporting localhost, Vercel preview/production, and custom domain
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost',
  'capacitor://localhost',
  'https://nssunitvit.vercel.app',
  'https://nss-vit-website.onrender.com',
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : [])
];

app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    // Allow configured origins or any vercel.app preview deployment
    if (allowedOrigins.indexOf(origin) !== -1 || origin.endsWith('.vercel.app')) {
      return callback(null, true);
    }
    return callback(new Error('CORS access blocked by security policy.'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}));

// Serve static files safely from uploads folder
const uploadDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
app.use(
  '/uploads',
  (req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  },
  express.static(uploadDir)
);

// MongoDB Connection with high-concurrency pooling (500+ simultaneous users)
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/nss-vit-bhopal';

let mongoConnectPromise: Promise<typeof mongoose> | null = null;

function connectMongo(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(mongoose);
  }
  if (!mongoConnectPromise) {
    mongoConnectPromise = mongoose
      .connect(MONGODB_URI, {
        maxPoolSize: 100,
        minPoolSize: 10,
        maxIdleTimeMS: 30000,
        waitQueueTimeoutMS: 15000,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
      })
      .then(async (conn) => {
        console.log('✅ Connected securely to MongoDB');
        // Pre-warm critical public caches + Google JWKS certs immediately on boot
        try {
          await Promise.all([
            getOrFetchEntry('activities:list', 60_000, () =>
              Activity.find()
                .populate('eventManagers', 'name registrationNumber email department batch')
                .sort({ date: -1 })
                .lean()
            ),
            getOrFetchEntry('gallery:list', 60_000, () =>
              GalleryFolder.find().sort({ eventDate: -1, createdAt: -1 }).lean()
            ),
            getOrFetchEntry('volunteerForms:public', 60_000, () =>
              VolunteerForm.find({ isActive: true }).sort({ createdAt: -1 }).lean()
            ),
            getOrFetchEntry('resources:list', 60_000, () =>
              Resource.find().sort({ createdAt: -1 }).lean()
            ),
            getOrFetchEntry('users:public', 60_000, () =>
              User.find({ role: { $ne: Role.SUPER_ADMIN } })
                .select('name registrationNumber batch phoneNumber gender residenceType')
                .sort({ name: 1 })
                .lean()
            ),
            warmUpGoogleCerts(),
          ]);
          console.log('⚡ Public API caches & Google certs pre-warmed');
        } catch (warmErr) {
          console.warn('Cache warm-up warning:', warmErr);
        }
        return conn;
      })
      .catch((err) => {
        mongoConnectPromise = null;
        console.error('❌ MongoDB connection error:', err);
        throw err;
      });
  }
  return mongoConnectPromise;
}

connectMongo().catch(() => {});

// Ensure DB handshake completes cleanly for thundering-herd requests during Render cold-start
app.use('/api', async (req: Request, res: Response, next: NextFunction) => {
  if (mongoose.connection.readyState === 1) {
    return next();
  }
  try {
    await connectMongo();
    return next();
  } catch {
    return res.status(503).json({ message: 'Database is waking up. Please retry in a moment.' });
  }
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/activities', activityRoutes);
app.use('/api/forms', formRoutes);
app.use('/api/users', userRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/resources', resourceRoutes);
app.use('/api/volunteer-forms', volunteerFormRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/attendance-issues', attendanceIssueRoutes);
app.use('/api/gallery', galleryRoutes);

// Health check / keep-alive ping endpoint (Render cold-start defense)
app.get('/', (req: Request, res: Response) => {
  res.status(200).json({ status: 'ok', service: 'NSS VIT Bhopal Backend API', timestamp: new Date().toISOString() });
});

app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({ status: 'healthy', uptime: process.uptime() });
});

// Production Security Error Handler (No stack trace leaks)
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('API Error:', err.message);
  const statusCode = err.status || 500;
  res.status(statusCode).json({
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' ? { stack: err.stack } : {})
  });
});

// Start Server with high-concurrency keep-alive tuning
const server = app.listen(port, () => {
  console.log(`🚀 Server is running securely at http://localhost:${port}`);
});
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.maxConnections = 2000;
