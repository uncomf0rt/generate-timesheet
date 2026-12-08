/**
 * User-facing messages for the Jira OAuth failure codes.
 *
 * The server redirects back with `?jira_error=<code>`; this maps that code to
 * something the user can act on.
 */

const MESSAGES: Record<string, string> = {
  access_denied: 'Anda menolak akses ke Jira. Silakan coba lagi bila ingin menghubungkan.',
  invalid_state: 'Sesi otorisasi tidak valid. Silakan ulangi koneksi ke Jira.',
  session_expired: 'Sesi koneksi Jira sudah kedaluwarsa. Silakan coba lagi.',
  missing_code: 'Jira tidak mengembalikan kode otorisasi. Silakan coba lagi.',
  token_exchange_failed: 'Gagal menukar kode dengan Jira. Silakan coba lagi.',
  client_not_configured: 'Konfigurasi Jira di server belum lengkap.',
  refresh_failed: 'Sesi Jira sudah berakhir. Silakan hubungkan kembali ke Jira.',
  invalid_grant: 'Sesi Jira sudah berakhir. Silakan hubungkan kembali ke Jira.',
  network_error: 'Tidak dapat menghubungi server. Periksa koneksi internet Anda.',
};

export function jiraErrorMessage(code: string | null | undefined): string {
  if (!code) return 'Terjadi kesalahan saat menghubungkan ke Jira.';
  return MESSAGES[code] ?? 'Terjadi kesalahan saat menghubungkan ke Jira. Silakan coba lagi.';
}
