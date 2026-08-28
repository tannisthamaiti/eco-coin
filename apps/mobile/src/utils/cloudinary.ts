import { apiClient } from '../api/client';

export const uploadToCloudinary = async (base64String: string): Promise<string> => {
  // 1. Fetch secure signature from backend
  const sigResponse = await apiClient.get('/upload/signature');
  const { signature, timestamp, cloudName, apiKey } = sigResponse.data.data;

  // 2. Prepare formData for signed upload
  const formData = new FormData();
  
  // Create a Data URI from the base64 string
  // This bypasses the React Native FormData 'file' object parsing bug completely!
  const dataUri = `data:image/jpeg;base64,${base64String}`;
  formData.append('file', dataUri);

  formData.append('api_key', apiKey);
  formData.append('timestamp', timestamp.toString());
  formData.append('signature', signature);

  // 3. Upload directly to Cloudinary using the secure signature
  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: 'POST',
    body: formData,
    headers: {
      'Accept': 'application/json',
      // DO NOT set Content-Type explicitly in React Native for FormData, it strips the boundary!
    }
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Cloudinary Upload Failed: ${errorBody}`);
  }

  const data = await response.json();
  return data.secure_url;
};
