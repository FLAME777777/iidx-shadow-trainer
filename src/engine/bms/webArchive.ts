/**
 * 消えたページやファイルの、Internet Archive に残っている控え（LINK-010）。
 * いちばん新しい控えは「消えた後の案内」のことが多いので、読めていたときの一覧から選ぶ
 */
const HOST = /(^|\.)archive\.org$/i;

export const isArchived = (url: string): boolean => {
  try {
    return HOST.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** 控えの、元の場所。ページの中の相対リンクは、ここから読む */
export const originalOf = (url: string): string => /^https?:\/\/web\.archive\.org\/web\/\d{4,14}(?:[a-z]{2}_)?\/(https?:\/.*)$/i.exec(url)?.[1].replace(/^(https?:)\/(?=[^/])/i, '$1//') ?? url;

/** 読めていたときの控えを、新しいほうから3つ聞く */
export const captureList = (url: string): string => `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(url)}&output=json&fl=timestamp,original,mimetype&filter=statuscode:200&limit=-3`;

/** 一覧の答えから、中身をそのまま返す場所。なければ null */
export function captureOf(answer: string): string | null {
  let rows: unknown;
  try {
    rows = JSON.parse(answer);
  } catch {
    return null;
  }
  const last = Array.isArray(rows) ? (rows.slice(1).at(-1) as unknown) : null;
  if (!Array.isArray(last) || !/^\d{14}$/.test(String(last[0])) || !/^https?:\/\//i.test(String(last[1]))) return null;
  return `https://web.archive.org/web/${last[0]}id_/${last[1]}`;
}

/** 消えているか、その場所が無くなった知らせか。混んでいる・断られたときは、控えを探さない */
export const isGone = (text: string): boolean => /HTTP (404|410)|配布元が見つかりません|読み込めませんでした（/.test(text);
