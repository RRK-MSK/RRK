export type BroadcastPayload = {
  title: string;
  body: string;
  photoUrls: string[];
  includeAppButton: boolean;
  linkText: string;
  linkUrl: string;
};

export type BroadcastBatchResult = {
  id: string;
  audience: number;
  sent: number;
  failed: number;
  blocked: number;
  remaining: number;
  processed: number;
  status: string;
};

export type PreparedBroadcastMessage = {
  html: string;
  photoUrls: string[];
  buttons: BroadcastButton[];
};

export type BroadcastButton = {
  text: string;
  url?: string;
  webAppUrl?: string;
};
