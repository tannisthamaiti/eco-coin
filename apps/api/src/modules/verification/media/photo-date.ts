import sharp from "sharp";

/**
 * When a photo was taken, read from the date the camera wrote into it (EXIF).
 *
 * Written here rather than added as a dependency: only two fields are needed,
 * the date and time the picture was taken and, when the phone recorded it, its
 * time zone. sharp already hands over the raw EXIF block.
 *
 * NOT PROOF. EXIF can be edited, and many images carry none: screenshots, and
 * photos that were downloaded or forwarded through a messaging app. A date here
 * says what the file claims, nothing more.
 */
const TAG_DATETIME = 0x0132;
const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;
const TAG_OFFSET_TIME = 0x9010;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;

type Entry = { type: number; count: number; at: number };

/** The raw date strings from an EXIF block, or nulls when it is absent or unreadable. */
export function readExifDate(exif: Buffer): { dateTime: string | null; offset: string | null } {
  const none = { dateTime: null, offset: null };
  try {
    const base = exif.toString("latin1", 0, 6) === "Exif\0\0" ? 6 : 0;
    const order = exif.toString("latin1", base, base + 2);
    if (order !== "II" && order !== "MM") return none;
    const le = order === "II";
    const u16 = (o: number) => (le ? exif.readUInt16LE(o) : exif.readUInt16BE(o));
    const u32 = (o: number) => (le ? exif.readUInt32LE(o) : exif.readUInt32BE(o));

    const ifd = (start: number) => {
      const tags = new Map<number, Entry>();
      const count = u16(start);
      for (let i = 0; i < count; i++) {
        const e = start + 2 + i * 12;
        tags.set(u16(e), { type: u16(e + 2), count: u32(e + 4), at: e + 8 });
      }
      return tags;
    };

    // Type 2 is ASCII. Up to four bytes sit in the entry itself; longer values,
    // which every date is, sit at an offset from the start of the TIFF header.
    const ascii = (entry?: Entry) => {
      if (!entry || entry.type !== 2 || entry.count === 0) return null;
      const start = entry.count > 4 ? base + u32(entry.at) : entry.at;
      if (start + entry.count > exif.length) return null;
      return exif.toString("latin1", start, start + entry.count).split("\0")[0]!.trim() || null;
    };

    const main = ifd(base + u32(base + 4));
    const pointer = main.get(TAG_EXIF_IFD);
    const sub = pointer ? ifd(base + u32(pointer.at)) : new Map<number, Entry>();

    return {
      dateTime: ascii(sub.get(TAG_DATETIME_ORIGINAL)) ?? ascii(sub.get(TAG_DATETIME_DIGITIZED)) ?? ascii(main.get(TAG_DATETIME)),
      offset: ascii(sub.get(TAG_OFFSET_TIME_ORIGINAL)) ?? ascii(sub.get(TAG_OFFSET_TIME)),
    };
  } catch {
    // A truncated or malformed block reads past the end and throws; that is
    // the same as having no date.
    return none;
  }
}

/**
 * "2026:09:15 10:30:00" plus an offset such as "+05:30". EXIF dates are local
 * time; when the photo has no offset, `assumedOffset` is used.
 */
export function parseExifDateTime(dateTime: string, offset: string | null, assumedOffset: string): Date | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(dateTime.trim());
  if (!m || m[1] === "0000") return null;
  const zone = offset && /^[+-]\d{2}:\d{2}$/.test(offset.trim()) ? offset.trim() : assumedOffset;
  const date = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${zone}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** When the photo file says it was taken, or null when it does not say. */
export async function photoDateFromFile(bytes: Buffer, assumedOffset: string): Promise<Date | null> {
  try {
    const { exif } = await sharp(bytes).metadata();
    if (!exif) return null;
    const { dateTime, offset } = readExifDate(exif);
    return dateTime ? parseExifDateTime(dateTime, offset, assumedOffset) : null;
  } catch {
    return null;
  }
}
