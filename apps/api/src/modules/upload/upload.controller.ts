import { Request, Response } from "express";
import { v2 as cloudinary } from "cloudinary";
import { ApiError } from "../../utils/api-response.js";

export const getCloudinarySignature = async (req: Request, res: Response) => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;

  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    throw new ApiError(500, "Cloudinary credentials are not configured on the server.");
  }

  const timestamp = Math.round(new Date().getTime() / 1000);

  // We can add more parameters to sign if needed (e.g. folder, eager transformations)
  const paramsToSign = {
    timestamp,
  };

  const signature = cloudinary.utils.api_sign_request(paramsToSign, CLOUDINARY_API_SECRET);

  res.json({
    success: true,
    data: {
      signature,
      timestamp,
      cloudName: CLOUDINARY_CLOUD_NAME,
      apiKey: CLOUDINARY_API_KEY,
    }
  });
};
