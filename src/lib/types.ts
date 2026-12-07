export interface OAuthToken {
  access_token: string;
  refresh_token?: string;
  /** Lifetime of the access token in seconds, as returned by Atlassian. */
  expires_in?: number;
  /** Absolute expiry as epoch milliseconds — what expiry checks compare against. */
  expires_at?: number;
  token_type: string;
  scope?: string;
}

export interface JiraOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  authorizationServerUrl: string; // e.g. https://auth.atlassian.com
}

export interface Config {
  company: CompanyName;
  adoOrg: string;
  adoProject: string;
  adoEmail: string;
  azurePat: string;
  startDate: string;
  endDate: string;
  jiraToken?: OAuthToken;
  autoFillFromExternal: boolean;
}

export type KeteranganType = 'Hari kerja' | 'Libur' | 'Sakit' | 'Izin' | 'Cuti';

export interface DayRecord {
  date: Date;
  isWeekend: boolean;
  isHoliday: boolean;
  holidayName?: string;
  commits: string[];
  tasks: string[];
  editableActivity?: string;
  status: KeteranganType;
  jamMulai?: string;
  jamBerakhir?: string;
}

export type CompanyName = 'ENIGMA' | 'KOBUS';

export interface EmployeeInfo {
  company: CompanyName;
  nik: string;
  nama: string;
  consultantRole: string;
  diketahuiOleh: string;
  disetujuiOleh: string;
}

export interface SignatureData {
  imageData: string; // base64 data URL
  type: 'draw' | 'upload';
}

export interface ADOProject {
  id: string;
  name: string;
}
