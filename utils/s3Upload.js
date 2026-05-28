const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");

const s3 = new S3Client({
  region: process.env.AWS_DEFAULT_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const { v4: uuidv4 } = require("uuid");

const uploadToS3 = async (file,folderPath) => {
  const fileKey = `${folderPath}/${uuidv4()}_${file.originalname}`;

  const command = new PutObjectCommand({
    Bucket: process.env.AWS_BUCKET,
    Key: fileKey,
    Body: file.buffer,
    ContentType: file.mimetype,
  });

  await s3.send(command);

  return `${fileKey}`;
};

module.exports={uploadToS3}