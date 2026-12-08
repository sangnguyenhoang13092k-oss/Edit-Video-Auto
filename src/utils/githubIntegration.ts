export interface GitHubReleaseAsset {
  name: string;
  sizeBytes: number;
  downloadCount: number;
  browserDownloadUrl: string;
  contentType: string;
}

export interface GitHubReleaseInfo {
  repo: string;
  tagName: string;
  releaseName: string;
  publishedAt: string;
  htmlUrl: string;
  exeAsset: GitHubReleaseAsset | null;
  zipAsset: GitHubReleaseAsset | null;
  assets: GitHubReleaseAsset[];
}

export function normalizeGitHubRepo(input: string): string {
  const raw = String(input || '').trim();
  if (!raw) return '';

  // Cho phép nhập trực tiếp URL https://github.com/owner/repo hoặc https://owner.github.io/repo
  try {
    if (/^https?:\/\//i.test(raw)) {
      const u = new URL(raw);
      if (u.hostname.toLowerCase() === 'github.com') {
        const parts = u.pathname.split('/').filter(Boolean);
        if (parts.length >= 2) {
          return `${parts[0]}/${parts[1].replace(/\.git$/i, '')}`;
        }
      }
      if (u.hostname.toLowerCase().endsWith('.github.io')) {
        const owner = u.hostname.split('.')[0];
        const parts = u.pathname.split('/').filter(Boolean);
        const repo = parts[0] || `${owner}.github.io`;
        return `${owner}/${repo}`;
      }
    }
  } catch {
    // fallback parse
  }

  const cleaned = raw
    .replace(/^github\.com\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '');
  const segs = cleaned.split('/').filter(Boolean);
  if (segs.length >= 2) {
    return `${segs[0]}/${segs[1]}`;
  }
  return cleaned;
}

export function detectGitHubRepoFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const host = window.location.hostname.toLowerCase();
  if (!host.endsWith('.github.io')) return '';
  const owner = host.replace(/\.github\.io$/, '');
  const parts = window.location.pathname.split('/').filter(Boolean);
  const repo = parts[0] || `${owner}.github.io`;
  return owner && repo ? `${owner}/${repo}` : '';
}

export function getGitHubReleasesPageUrl(repo: string): string {
  const norm = normalizeGitHubRepo(repo);
  return norm ? `https://github.com/${norm}/releases` : 'https://github.com';
}

export function getGitHubActionsUrl(repo: string): string {
  const norm = normalizeGitHubRepo(repo);
  return norm ? `https://github.com/${norm}/actions` : 'https://github.com';
}

export function getGitHubPagesUrl(repo: string): string {
  const norm = normalizeGitHubRepo(repo);
  if (!norm.includes('/')) return '';
  const [owner, name] = norm.split('/');
  if (name.toLowerCase() === `${owner.toLowerCase()}.github.io`) {
    return `https://${owner}.github.io/`;
  }
  return `https://${owner}.github.io/${name}/`;
}

function mapReleasePayload(repo: string, data: Record<string, unknown>): GitHubReleaseInfo {
  const rawAssets = Array.isArray(data.assets) ? data.assets : [];
  const assets: GitHubReleaseAsset[] = rawAssets
    .map((a) => {
      const item = a as Record<string, unknown>;
      return {
        name: String(item.name || ''),
        sizeBytes: Number(item.size || 0),
        downloadCount: Number(item.download_count || 0),
        browserDownloadUrl: String(item.browser_download_url || ''),
        contentType: String(item.content_type || ''),
      };
    })
    .filter((a) => a.name && a.browserDownloadUrl);

  const exeAsset =
    assets.find((a) => a.name.toLowerCase().endsWith('.exe')) || null;
  const zipAsset =
    assets.find((a) => a.name.toLowerCase().endsWith('.zip')) || null;

  return {
    repo,
    tagName: String(data.tag_name || ''),
    releaseName: String(data.name || data.tag_name || 'Bản phát hành mới nhất'),
    publishedAt: String(data.published_at || ''),
    htmlUrl: String(data.html_url || getGitHubReleasesPageUrl(repo)),
    exeAsset,
    zipAsset,
    assets,
  };
}

export async function fetchLatestGitHubRelease(repoInput: string): Promise<{
  ok: boolean;
  release?: GitHubReleaseInfo;
  error?: string;
}> {
  const repo = normalizeGitHubRepo(repoInput);
  if (!repo || !repo.includes('/')) {
    return { ok: false, error: 'Vui lòng nhập đúng định dạng owner/repo (ví dụ: ten-ban/video-auto-design).' };
  }

  try {
    const latestUrl = `https://api.github.com/repos/${repo}/releases/latest`;
    const res = await fetch(latestUrl, {
      headers: { Accept: 'application/vnd.github+json' },
    });

    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      return { ok: true, release: mapReleasePayload(repo, json) };
    }

    if (res.status === 404) {
      // Thử đọc danh sách releases (kể cả prerelease)
      const listRes = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=5`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (listRes.ok) {
        const list = (await listRes.json()) as Array<Record<string, unknown>>;
        if (Array.isArray(list) && list.length > 0) {
          return { ok: true, release: mapReleasePayload(repo, list[0]) };
        }
      }
      return {
        ok: false,
        error: `Kho ${repo} chưa có bản Release nào (hoặc kho đang đặt Private). Hãy chạy workflow GitHub Actions để tạo file .exe.`,
      };
    }

    if (res.status === 403) {
      return {
        ok: false,
        error: 'GitHub API tạm giới hạn tần suất truy vấn. Bạn vẫn có thể mở trang GitHub Releases để tải trực tiếp.',
      };
    }

    return { ok: false, error: `GitHub API trả về mã lỗi ${res.status}.` };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không thể kết nối GitHub API (có thể đang Offline).',
    };
  }
}
