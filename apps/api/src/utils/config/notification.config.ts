import nodemailer from "nodemailer";

export const getEmailConfig = () => ({
  host: process.env.SMTP_HOST!,
  port: Number(process.env.SMTP_PORT) || 587,
  auth: {
    user: process.env.SMTP_USER!,
    pass: process.env.SMTP_PASS!,
  },
  from: process.env.FROM_EMAIL!
});

export const getSMSConfig = () => ({
  authKey: process.env.MSG91_AUTH_KEY || '',
  url: 'https://control.msg91.com/api/v5/flow'
});

export const emailTransporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});
