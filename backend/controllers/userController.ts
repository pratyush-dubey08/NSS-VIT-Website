import ChangeRequest from '../models/ChangeRequest';
import Registration from '../models/Registration';
import { Request, Response } from 'express';
import User, { Role } from '../models/User';
import bcrypt from 'bcryptjs';
import { getOrFetchEntry, sendCachedEntry, invalidateCache } from '../utils/cache';

// Get all volunteers with real-time attended events count
export const getVolunteers = async (req: Request, res: Response) => {
  try {
    const volunteers = await User.find({ role: { $ne: Role.SUPER_ADMIN } })
      .select('-password')
      .sort({ name: 1 })
      .lean();

    // Dynamically aggregate real attendance (both ATTENDED and BUNKED) from Registration collection
    // This guarantees 100% mathematical synchronization between individual report and combined batch report
    const attendanceAgg = await Registration.aggregate([
      {
        $group: {
          _id: '$userId',
          totalEvents: { $sum: 1 },
          attendedCount: {
            $sum: { $cond: [{ $eq: ['$attendanceStatus', 'ATTENDED'] }, 1, 0] }
          },
          bunkedCount: {
            $sum: { $cond: [{ $eq: ['$attendanceStatus', 'BUNKED'] }, 1, 0] }
          },
          activities: { $addToSet: '$activityId' }
        }
      }
    ]);

    const attendanceMap = new Map<string, { total: number; attended: number; bunked: number; activities: any[] }>();
    attendanceAgg.forEach((a: any) => {
      if (a._id) {
        attendanceMap.set(a._id.toString(), {
          total: a.totalEvents || 0,
          attended: a.attendedCount || 0,
          bunked: a.bunkedCount || 0,
          activities: a.activities || []
        });
      }
    });

    const enrichedVolunteers = volunteers.map((v: any) => {
      const att = attendanceMap.get(v._id.toString());
      const realAttended = att ? att.attended : (v.eventsAttendedCount ?? v.participatedActivities?.length ?? 0);
      const realBunked = att ? att.bunked : (v.bunks || 0);
      const realActivities = (att && att.activities && att.activities.length > 0) ? att.activities : (v.participatedActivities || []);
      return {
        ...v,
        eventsAttendedCount: realAttended,
        bunks: realBunked,
        totalEventsEnrolled: att ? att.total : (realAttended + realBunked),
        participatedActivities: realActivities,
      };
    });

    res.status(200).json(enrichedVolunteers);
  } catch (error) {
    console.error('Error fetching volunteers:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Get public list of volunteers (cached with singleflight + auto-invalidated on writes)
export const getPublicVolunteers = async (req: Request, res: Response) => {
  try {
    const entry = await getOrFetchEntry('users:public', 60_000, async () => {
      return User.find({ role: { $ne: Role.SUPER_ADMIN } })
        .select('name registrationNumber batch phoneNumber gender residenceType')
        .sort({ name: 1 })
        .lean();
    });
    sendCachedEntry(req, res, entry);
  } catch (error) {
    console.error('Error fetching public volunteers:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Get current volunteer / user's own profile
export const getMyProfile = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const user = await User.findById(userId).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'Volunteer profile not found' });
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.status(200).json(user);
  } catch (error) {
    console.error('Error fetching profile:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Add a single volunteer
export const addVolunteer = async (req: Request, res: Response) => {
  try {
    const { name, registrationNumber, email, phoneNumber, batch, gender, residenceType } = req.body;
    
    const existing = await User.findOne({ registrationNumber });
    if (existing) {
      return res.status(400).json({ message: 'Volunteer with this registration number already exists' });
    }

    const volunteer = await User.create({
      name,
      registrationNumber: registrationNumber.toUpperCase(),
      email,
      phoneNumber,
      batch,
      gender,
      residenceType,
      role: Role.VOLUNTEER,
      accumulatedHours: 0,
      bunks: 0
    });

    invalidateCache('users:');
    res.status(201).json(volunteer);
  } catch (error) {
    console.error('Error adding volunteer:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Bulk add volunteers
export const bulkAddVolunteers = async (req: Request, res: Response) => {
  try {
    const { volunteers } = req.body; // array of objects
    
    if (!Array.isArray(volunteers) || volunteers.length === 0) {
      return res.status(400).json({ message: 'Invalid data format' });
    }

    // Process array with clean field sanitation
    const toInsert = volunteers
      .filter((v: any) => v && (v.name || v.registrationNumber))
      .map((v: any) => {
        const item: any = {
          name: (v.name || 'Volunteer').trim(),
          registrationNumber: (v.registrationNumber || '').trim().toUpperCase(),
          role: Role.VOLUNTEER,
          accumulatedHours: 0,
          bunks: 0
        };

        if (v.email && String(v.email).trim()) {
          item.email = String(v.email).trim().toLowerCase();
        }

        if (v.phoneNumber && String(v.phoneNumber).trim()) {
          item.phoneNumber = String(v.phoneNumber).trim();
        }

        if (v.batch && String(v.batch).trim()) {
          item.batch = String(v.batch).trim();
        }

        const validGenders = ['Male', 'Female', 'Other'];
        if (v.gender && validGenders.includes(v.gender)) {
          item.gender = v.gender;
        }

        const validResidence = ['Hosteller', 'Day Scholar'];
        if (v.residenceType && validResidence.includes(v.residenceType)) {
          item.residenceType = v.residenceType;
        }

        return item;
      });

    if (toInsert.length === 0) {
      return res.status(400).json({ message: 'No valid volunteer records to insert.' });
    }

    const result = await User.insertMany(toInsert, { ordered: false });
    invalidateCache('users:');

    res.status(201).json({ 
      message: `Successfully added ${result.length} volunteer(s).`,
      count: result.length
    });
  } catch (error: any) {
    console.error('Error bulk adding volunteers:', error);
    // When ordered: false, duplicate keys throw error but non-duplicates are inserted
    if (error?.code === 11000 || error?.writeErrors?.length > 0) {
      invalidateCache('users:');
      const insertedCount = error?.insertedDocs?.length || 0;
      return res.status(200).json({ 
        message: 'Volunteers imported. Existing duplicates (Reg No / Email) were skipped automatically.',
        insertedCount,
        partial: true 
      });
    }
    res.status(500).json({ message: error.message || 'Server Error while importing volunteers' });
  }
};

// Update volunteer (bunks, certificates, etc.)
export const updateVolunteer = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { bunks, accumulatedHours, certificates, position, name, email, batch, gender, residenceType, phoneNumber, registrationNumber, newCertificate } = req.body;

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ message: 'Volunteer not found' });
    }

    if (bunks !== undefined) user.bunks = bunks;
    if (accumulatedHours !== undefined) user.accumulatedHours = accumulatedHours;
    if (certificates !== undefined) user.certificates = certificates;
    if (newCertificate) {
      if (!user.certificates) user.certificates = [];
      user.certificates.push(newCertificate);
    }
    if (position !== undefined) user.position = position;
    if (name !== undefined) user.name = name.trim();
    
    // Sanitize optional fields to prevent empty string enum/unique index validation crashes
    if (email !== undefined) {
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      user.email = cleanEmail || undefined;
    }
    if (batch !== undefined) {
      const cleanBatch = typeof batch === 'string' ? batch.trim() : '';
      user.batch = cleanBatch || undefined;
    }
    if (phoneNumber !== undefined) {
      const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';
      user.phoneNumber = cleanPhone || undefined;
    }

    if (gender !== undefined) {
      const cleanGender = typeof gender === 'string' ? gender.trim() : '';
      if (['Male', 'Female', 'Other'].includes(cleanGender)) {
        user.gender = cleanGender as any;
      } else {
        user.gender = undefined;
      }
    }

    if (residenceType !== undefined) {
      const cleanRes = typeof residenceType === 'string' ? residenceType.trim() : '';
      if (['Hosteller', 'Day Scholar'].includes(cleanRes)) {
        user.residenceType = cleanRes as any;
      } else {
        user.residenceType = undefined;
      }
    }

    if (registrationNumber !== undefined && typeof registrationNumber === 'string') {
      const newReg = registrationNumber.trim().toUpperCase();
      if (newReg && newReg !== user.registrationNumber) {
        const existing = await User.findOne({ registrationNumber: newReg, _id: { $ne: user._id } });
        if (existing) {
          return res.status(400).json({ message: `Registration number ${newReg} is already taken by ${existing.name}` });
        }
        user.registrationNumber = newReg;
      }
    }

    await user.save();
    invalidateCache('users:');

    res.status(200).json(user);
  } catch (error: any) {
    console.error('Error updating volunteer:', error);
    const msg = error.name === 'ValidationError' 
      ? Object.values(error.errors || {}).map((e: any) => e.message).join(', ') 
      : (error.message || 'Server Error');
    res.status(400).json({ message: msg });
  }
};

// Bulk update volunteers (supports both per-row updates and uniform field application)
export const bulkUpdateVolunteers = async (req: Request, res: Response) => {
  try {
    const { updates, ids, fields } = req.body;
    const validGenders = ['Male', 'Female', 'Other'];
    const validResidences = ['Hosteller', 'Day Scholar'];

    // Mode 1: Uniform field update across an array of IDs
    if (Array.isArray(ids) && ids.length > 0 && fields && typeof fields === 'object') {
      const setObj: Record<string, any> = {};
      const unsetObj: Record<string, any> = {};

      if (fields.gender !== undefined) {
        const cleanGender = typeof fields.gender === 'string' ? fields.gender.trim() : '';
        if (validGenders.includes(cleanGender)) {
          setObj.gender = cleanGender;
        } else {
          unsetObj.gender = 1;
        }
      }

      if (fields.residenceType !== undefined) {
        const cleanRes = typeof fields.residenceType === 'string' ? fields.residenceType.trim() : '';
        if (validResidences.includes(cleanRes)) {
          setObj.residenceType = cleanRes;
        } else {
          unsetObj.residenceType = 1;
        }
      }

      if (fields.batch !== undefined) {
        const cleanBatch = typeof fields.batch === 'string' ? fields.batch.trim() : '';
        if (cleanBatch) {
          setObj.batch = cleanBatch;
        } else {
          unsetObj.batch = 1;
        }
      }

      const updateQuery: any = {};
      if (Object.keys(setObj).length > 0) updateQuery.$set = setObj;
      if (Object.keys(unsetObj).length > 0) updateQuery.$unset = unsetObj;

      if (Object.keys(updateQuery).length === 0) {
        return res.status(400).json({ message: 'No valid fields provided for bulk update.' });
      }

      const result = await User.updateMany(
        { _id: { $in: ids }, role: { $ne: Role.SUPER_ADMIN } },
        updateQuery
      );
      invalidateCache('users:');

      return res.status(200).json({
        message: `Successfully updated ${result.modifiedCount} volunteer(s).`,
        updatedCount: result.modifiedCount,
        matchedCount: result.matchedCount
      });
    }

    // Mode 2: Per-row spreadsheet updates
    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ message: 'No updates provided.' });
    }

    let updatedCount = 0;
    const errors: { id: string; name?: string; message: string }[] = [];

    for (const row of updates) {
      if (!row || !row._id) continue;
      try {
        const user = await User.findById(row._id);
        if (!user || user.role === Role.SUPER_ADMIN) {
          errors.push({ id: String(row._id), name: row.name, message: 'Volunteer not found' });
          continue;
        }

        if (row.name !== undefined && String(row.name).trim()) {
          user.name = String(row.name).trim();
        }

        if (row.email !== undefined) {
          const cleanEmail = typeof row.email === 'string' ? row.email.trim().toLowerCase() : '';
          user.email = cleanEmail || undefined;
        }

        if (row.batch !== undefined) {
          const cleanBatch = typeof row.batch === 'string' ? row.batch.trim() : '';
          user.batch = cleanBatch || undefined;
        }

        if (row.phoneNumber !== undefined) {
          const cleanPhone = typeof row.phoneNumber === 'string' ? row.phoneNumber.trim() : '';
          user.phoneNumber = cleanPhone || undefined;
        }

        if (row.gender !== undefined) {
          const cleanGender = typeof row.gender === 'string' ? row.gender.trim() : '';
          user.gender = validGenders.includes(cleanGender) ? (cleanGender as any) : undefined;
        }

        if (row.residenceType !== undefined) {
          const cleanRes = typeof row.residenceType === 'string' ? row.residenceType.trim() : '';
          user.residenceType = validResidences.includes(cleanRes) ? (cleanRes as any) : undefined;
        }

        if (row.registrationNumber !== undefined && typeof row.registrationNumber === 'string') {
          const newReg = row.registrationNumber.trim().toUpperCase();
          if (newReg && newReg !== user.registrationNumber) {
            const existing = await User.findOne({ registrationNumber: newReg, _id: { $ne: user._id } });
            if (existing) {
              errors.push({
                id: String(row._id),
                name: user.name,
                message: `Reg No ${newReg} is already taken by ${existing.name}`
              });
              continue;
            }
            user.registrationNumber = newReg;
          }
        }

        await user.save();
        updatedCount += 1;
      } catch (rowErr: any) {
        errors.push({
          id: String(row._id),
          name: row.name,
          message: rowErr?.message || 'Update failed'
        });
      }
    }

    if (updatedCount === 0 && errors.length > 0) {
      return res.status(400).json({
        message: errors[0].message,
        updatedCount: 0,
        errors
      });
    }

    if (updatedCount > 0) {
      invalidateCache('users:');
    }

    return res.status(200).json({
      message: errors.length > 0
        ? `Updated ${updatedCount} volunteer(s), ${errors.length} failed.`
        : `Successfully updated ${updatedCount} volunteer(s).`,
      updatedCount,
      errors
    });
  } catch (error: any) {
    console.error('Error bulk updating volunteers:', error);
    res.status(500).json({ message: error.message || 'Server Error during bulk update' });
  }
};

// Delete volunteer

// Bulk delete volunteers
export const bulkDeleteVolunteers = async (req: Request, res: Response) => {
  try {
    const ids = req.body.ids || req.body.userIds;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ message: 'No volunteer IDs provided' });
    }
    const result = await User.deleteMany({ _id: { $in: ids }, role: { $ne: Role.SUPER_ADMIN } });
    // Cascade delete all event registrations for these volunteers
    await Registration.deleteMany({ userId: { $in: ids } });
    invalidateCache('users:');
    res.status(200).json({ message: `${result.deletedCount} volunteers removed`, deletedCount: result.deletedCount });
  } catch (error) {
    console.error('Error bulk deleting volunteers:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const deleteVolunteer = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await User.findByIdAndDelete(id);
    // Cascade delete all registrations across all activities for this volunteer
    await Registration.deleteMany({ userId: id });
    invalidateCache('users:');
    res.status(200).json({ message: 'Volunteer removed and deleted from all activities' });
  } catch (error) {
    console.error('Error deleting volunteer:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Update my own profile (Volunteer/User)
export const updateMyProfile = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.userId;
    const { name, email, batch, gender, residenceType, phoneNumber } = req.body;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (name !== undefined) user.name = name;
    if (email !== undefined) user.email = email;
    if (batch !== undefined) user.batch = batch;
    if (gender !== undefined) user.gender = gender;
    if (residenceType !== undefined) user.residenceType = residenceType;
    if (phoneNumber !== undefined) user.phoneNumber = phoneNumber;

    await user.save();
    invalidateCache('users:');

    res.status(200).json(user);
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};


// Get full report card and activity attendance for a single volunteer
export const getVolunteerReport = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const volunteer = await User.findById(id).select('-password');
    if (!volunteer) {
      return res.status(404).json({ message: 'Volunteer not found' });
    }

    // Find all registrations for this volunteer across all activities
    const registrations = await Registration.find({ userId: id })
      .populate('activityId', 'title date category hours venue bannerUrl');

    // Strictly sort registrations by the actual event date descending (RECENT to OLD)
    registrations.sort((a: any, b: any) => {
      const timeA = a.activityId?.date ? new Date(a.activityId.date).getTime() : 0;
      const timeB = b.activityId?.date ? new Date(b.activityId.date).getTime() : 0;
      return timeB - timeA;
    });

    const totalEvents = registrations.length;
    const attendedEvents = registrations.filter(r => r.attendanceStatus === 'ATTENDED').length;
    const bunkedEvents = registrations.filter(r => r.attendanceStatus === 'BUNKED').length;
    const pendingEvents = registrations.filter(r => r.attendanceStatus === 'PENDING').length;
    
    const calculatedHours = registrations
      .filter(r => r.attendanceStatus === 'ATTENDED')
      .reduce((sum, r: any) => sum + (Number(r.activityId?.hours) || 0), 0);

    const totalHours = calculatedHours > 0 ? calculatedHours : (volunteer.accumulatedHours || 0);

    res.status(200).json({
      volunteer,
      stats: {
        totalEvents,
        attendedEvents,
        bunkedEvents,
        pendingEvents,
        attendanceRate: totalEvents > 0 ? Math.round((attendedEvents / totalEvents) * 100) : 100,
        totalHours
      },
      activities: registrations.map((r: any) => ({
        id: r._id,
        activityId: r.activityId?._id,
        title: r.activityId?.title || 'Community Service Activity',
        rawDate: r.activityId?.date || null,
        date: r.activityId?.date ? new Date(r.activityId.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'N/A',
        category: r.activityId?.category || 'General',
        venue: r.activityId?.venue || 'Campus',
        hours: r.activityId?.hours || 0,
        registrationStatus: r.status,
        attendanceStatus: r.attendanceStatus, // 'ATTENDED' | 'BUNKED' | 'PENDING'
        registeredAt: r.createdAt
      }))
    });
  } catch (error) {
    console.error('Error fetching volunteer report:', error);
    res.status(500).json({ message: 'Server error fetching volunteer report' });
  }
};

// Volunteer submits a profile correction request
export const createChangeRequest = async (req: any, res: any) => {
  try {
    const userId = req.user?.userId || req.user?._id;
    if (!userId) {
      return res.status(401).json({ message: 'User not authenticated' });
    }

    const dbUser = await User.findById(userId).select('name registrationNumber email').lean();
    if (!dbUser) {
      return res.status(404).json({ message: 'Volunteer profile not found' });
    }

    const { field, currentValue, requestedValue, reason } = req.body;

    if (!field || !requestedValue || !String(requestedValue).trim()) {
      return res.status(400).json({ message: 'Field and requested correct value are required' });
    }

    const newRequest = await ChangeRequest.create({
      user: dbUser._id,
      volunteerName: dbUser.name || 'Volunteer',
      registrationNumber: dbUser.registrationNumber || '-',
      email: dbUser.email || '',
      field,
      currentValue: currentValue ? String(currentValue) : '',
      requestedValue: String(requestedValue).trim(),
      reason: reason ? String(reason).trim() : '',
      status: 'Pending'
    });

    res.status(201).json({
      message: 'Correction request submitted successfully! NSS Admin will review and update it.',
      request: newRequest
    });
  } catch (error) {
    console.error('Error creating change request:', error);
    res.status(500).json({ message: 'Failed to submit correction request' });
  }
};

// Volunteer gets their own change requests
export const getMyChangeRequests = async (req: any, res: any) => {
  try {
    const userId = req.user?.userId || req.user?._id;
    if (!userId) {
      return res.status(401).json({ message: 'User not authenticated' });
    }

    const requests = await ChangeRequest.find({ user: userId }).sort({ createdAt: -1 }).lean();
    res.status(200).json(requests);
  } catch (error) {
    console.error('Error fetching my change requests:', error);
    res.status(500).json({ message: 'Failed to fetch change requests' });
  }
};

// Admin gets all change requests
export const getAllChangeRequests = async (req: any, res: any) => {
  try {
    const requests = await ChangeRequest.find()
      .populate('user', 'name registrationNumber email phoneNumber batch gender residenceType')
      .sort({ createdAt: -1 })
      .lean();
    res.status(200).json(requests);
  } catch (error) {
    console.error('Error fetching all change requests:', error);
    res.status(500).json({ message: 'Failed to fetch change requests' });
  }
};

// Admin updates change request status (e.g. 'Accepted' or 'Pending')
export const updateChangeRequestStatus = async (req: any, res: any) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const request = await ChangeRequest.findById(id);
    if (!request) {
      return res.status(404).json({ message: 'Change request not found' });
    }

    request.status = status || 'Accepted';
    request.reviewedAt = new Date();
    const reviewerId = req.user?.userId || req.user?._id;
    if (reviewerId) {
      request.reviewedBy = reviewerId;
    }

    await request.save();
    res.status(200).json({
      message: `Request marked as ${request.status}`,
      request
    });
  } catch (error) {
    console.error('Error updating change request status:', error);
    res.status(500).json({ message: 'Failed to update change request status' });
  }
};
