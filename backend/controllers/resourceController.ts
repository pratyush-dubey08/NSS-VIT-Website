import { Request, Response } from 'express';
import Resource from '../models/Resource';
import User from '../models/User';
import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';
import { getOrFetchEntry, sendCachedEntry, invalidateCache } from '../utils/cache';

function normalizeBatches(input: any): string[] {
  let arr = input;
  if (typeof input === 'string') {
    try {
      arr = JSON.parse(input);
    } catch {
      arr = input.split(',');
    }
  }
  if (!Array.isArray(arr)) return [];
  return Array.from(
    new Set(arr.map((b: any) => String(b || '').trim()).filter(Boolean))
  );
}

function resolveBatch(batch?: string, regNo?: string): string {
  const clean = batch ? String(batch).trim() : '';
  if (clean) return clean;
  const regMatch = regNo ? String(regNo).trim().match(/^(\d{2})/) : null;
  return regMatch ? `20${regMatch[1]}` : '';
}

export const getResources = async (req: Request, res: Response) => {
  try {
    const userRole = (req as any).user?.role;
    const userId = (req as any).user?.userId;
    const isAdmin = userRole === 'SUPER_ADMIN' || userRole === 'PROGRAM_OFFICER';

    const entry = await getOrFetchEntry('resources:list', 60_000, async () => {
      return Resource.find().sort({ createdAt: -1 }).lean();
    });

    if (isAdmin) {
      return sendCachedEntry(req, res, entry, 'no-cache');
    }

    let userBatch = '';
    if (userId) {
      const u = await User.findById(userId).select('batch registrationNumber').lean();
      userBatch = resolveBatch(u?.batch, u?.registrationNumber);
    }

    const filtered = (entry.value as any[]).filter((r: any) => {
      const targets = Array.isArray(r.targetBatches) ? r.targetBatches.filter(Boolean) : [];
      if (targets.length === 0) return true;
      return Boolean(userBatch && targets.includes(userBatch));
    });

    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json(filtered);
  } catch (error) {
    console.error('Error fetching resources:', error);
    res.status(500).json({ message: 'Error fetching resources' });
  }
};

export const createResource = async (req: Request, res: Response) => {
  try {
    let { title, category, fileUrl, targetBatches } = req.body;

    // If file uploaded directly via multipart form
    if (req.file) {
      const isCloudinaryConfigured = Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
      );

      if (isCloudinaryConfigured) {
        try {
          const uploadResult: any = await new Promise((resolve, reject) => {
            const stats = fs.statSync(req.file!.path);
            if (stats.size > 20 * 1024 * 1024) {
              cloudinary.uploader.upload_large(req.file!.path, {
                folder: 'nss_vit_resources',
                resource_type: 'auto',
                chunk_size: 6000000,
              }, (err, res) => {
                if (err) return reject(err);
                resolve(res);
              });
            } else {
              cloudinary.uploader.upload(req.file!.path, {
                folder: 'nss_vit_resources',
                resource_type: 'auto',
              })
              .then(resolve)
              .catch(reject);
            }
          });

          fileUrl = uploadResult?.secure_url || uploadResult?.url;
          fs.unlink(req.file.path, () => {});
        } catch (cloudErr) {
          console.error('Cloudinary upload error in createResource, falling back to local disk:', cloudErr);
          const protocol = req.headers['x-forwarded-proto'] || req.protocol;
          const host = req.headers['x-forwarded-host'] || req.get('host');
          const baseUrl = process.env.BACKEND_URL || (protocol + '://' + host);
          fileUrl = baseUrl + '/uploads/' + req.file.filename;
        }
      } else {
        const protocol = req.headers['x-forwarded-proto'] || req.protocol;
        const host = req.headers['x-forwarded-host'] || req.get('host');
        const baseUrl = process.env.BACKEND_URL || (protocol + '://' + host);
        fileUrl = baseUrl + '/uploads/' + req.file.filename;
      }
    }
    
    if (!title || !fileUrl) {
      return res.status(400).json({ message: 'Title and fileUrl or uploaded file are required' });
    }

    const resource = new Resource({
      title,
      category: category || 'document',
      fileUrl,
      targetBatches: normalizeBatches(targetBatches)
    });

    await resource.save();
    invalidateCache('resources:');
    res.status(201).json(resource);
  } catch (error) {
    console.error('Error creating resource:', error);
    res.status(500).json({ message: 'Error creating resource' });
  }
};

export const updateResource = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updateData: any = {};
    if (req.body.title !== undefined) updateData.title = req.body.title;
    if (req.body.category !== undefined) updateData.category = req.body.category;
    if (req.body.targetBatches !== undefined) {
      updateData.targetBatches = normalizeBatches(req.body.targetBatches);
    }

    const updated = await Resource.findByIdAndUpdate(id, updateData, { new: true });
    if (!updated) {
      return res.status(404).json({ message: 'Resource not found' });
    }
    invalidateCache('resources:');
    res.status(200).json(updated);
  } catch (error) {
    console.error('Error updating resource:', error);
    res.status(500).json({ message: 'Error updating resource' });
  }
};

export const deleteResource = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const resource = await Resource.findByIdAndDelete(id);
    
    if (!resource) {
      return res.status(404).json({ message: 'Resource not found' });
    }

    invalidateCache('resources:');
    res.status(200).json({ message: 'Resource deleted successfully' });
  } catch (error) {
    console.error('Error deleting resource:', error);
    res.status(500).json({ message: 'Error deleting resource' });
  }
};
