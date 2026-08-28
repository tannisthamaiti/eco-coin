import { emailTransporter, getEmailConfig, getSMSConfig } from "../../utils/config/notification.config.js";
import { MessageTemplate } from "../../utils/templates/message.template.js";

export interface OTPService {
  sendOTP(to: string, otp: string, template: MessageTemplate): Promise<void>;
}

export class EmailOTPService implements OTPService {
  async sendOTP(to: string, otp: string, template: MessageTemplate): Promise<void> {
    const { from } = getEmailConfig();
    await emailTransporter.sendMail({
      from,
      to,
      subject: template.getSubject(),
      text: template.getBody(otp),
    });
  }
}

export class MobileOTPService implements OTPService {
  async sendOTP(to: string, otp: string, template: MessageTemplate): Promise<void> {
    // Format phone number to international standard without leading '+' (e.g. 91XXXXXXXXXX)
    let formattedPhone = to.replace(/\D/g, '');
    if (formattedPhone.length === 10) {
      formattedPhone = `91${formattedPhone}`;
    }

    // Always log OTP for easy local testing & debugging
    console.log(`\n🔑 [MOBILE OTP] Target: ${formattedPhone} | Code: ${otp}\n`);

    // 2Factor.in SMS (Popular Indian Gateway with pre-approved DLT)
    const twoFactorApiKey = process.env.TWOFACTOR_API_KEY;
    if (twoFactorApiKey) {
      try {
        const url = `https://2factor.in/API/V1/${twoFactorApiKey}/SMS/+${formattedPhone}/${otp}/AUTOGEN`;
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          console.log('[2Factor OTP Sent Successfully]:', JSON.stringify(data));
          return;
        } else {
          const errText = await res.text();
          console.error('[2Factor API Error]:', res.status, errText);
          throw new Error(`2Factor API Error: ${res.status} ${errText}`);
        }
      } catch (err) {
        console.error('[2Factor API Failed]:', err);
        throw err;
      }
    } else {
      console.warn("⚠️ TWOFACTOR_API_KEY is not set in .env. Logged OTP to console above.");
    }
  }
}
