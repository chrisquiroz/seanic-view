import { eq } from 'drizzle-orm';
import type { RecommendedSeriesItem, Series, UserSeriesMeta } from '@seanic-view/shared';
import { db } from '../db/index.js';
import { parseTagsJson, toSeriesDto } from '../db/mappers.js';
import { issues, userIssueMeta, type SeriesRow } from '../db/schema.js';
import { compareNatural } from '../utils/paths.js';
import { normalizeFranchiseKey } from './customCoverService.js';

export interface SeriesProgressSnapshot {
  readIssueCount: number;
  inProgressIssueCount: number;
  resumeIssueId: string | null;
}

interface RecommendationInput {
  userId: string;
  allSeries: SeriesRow[];
  progressBySeriesId: Map<string, SeriesProgressSnapshot>;
  userSeriesMetaById: Map<string, UserSeriesMeta>;
  limit?: number;
}

interface AffinityEntry {
  weight: number;
  label: string;
}

function addAffinity(map: Map<string, AffinityEntry>, rawLabel: string | null | undefined, weight: number): void {
  if (!rawLabel || weight <= 0) return;
  const label = rawLabel.trim();
  if (!label) return;
  const key = label.toLowerCase();
  const prev = map.get(key);
  if (prev) {
    prev.weight += weight;
  } else {
    map.set(key, { weight, label });
  }
}

function splitCreators(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;&]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

function addUniqueValues(target: Map<string, string>, values: string[]): void {
  for (const val of values) {
    const clean = val.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!target.has(key)) {
      target.set(key, clean);
    }
  }
}

export async function buildRecommendationsForUser(
  input: RecommendationInput
): Promise<RecommendedSeriesItem[]> {
  const limit = input.limit ?? 12;
  if (input.allSeries.length === 0) return [];

  // Safeguard 4: lean SQL projection — never load pages_json or full issue blobs
  const [issueMetaRows, leanIssues] = await Promise.all([
    db
      .select({
        issueId: userIssueMeta.issueId,
        isFavorite: userIssueMeta.isFavorite,
        rating: userIssueMeta.rating,
      })
      .from(userIssueMeta)
      .where(eq(userIssueMeta.userId, input.userId)),
    db
      .select({
        id: issues.id,
        seriesId: issues.seriesId,
        writer: issues.writer,
        penciller: issues.penciller,
        publisher: issues.publisher,
        characters: issues.characters,
        teams: issues.teams,
      })
      .from(issues),
  ]);

  const seriesIdByIssueId = new Map<string, string>();
  const seriesSignals = new Map<
    string,
    {
      creators: Map<string, string>;
      characters: Map<string, string>;
      teams: Map<string, string>;
      publishers: Map<string, string>;
    }
  >();

  const ensureSignalBucket = (seriesId: string) => {
    let bucket = seriesSignals.get(seriesId);
    if (!bucket) {
      bucket = {
        creators: new Map<string, string>(),
        characters: new Map<string, string>(),
        teams: new Map<string, string>(),
        publishers: new Map<string, string>(),
      };
      seriesSignals.set(seriesId, bucket);
    }
    return bucket;
  };

  for (const s of input.allSeries) {
    const bucket = ensureSignalBucket(s.id);
    addUniqueValues(bucket.characters, parseTagsJson(s.characters));
    addUniqueValues(bucket.teams, parseTagsJson(s.teams));
    if (s.publisher) addUniqueValues(bucket.publishers, [s.publisher]);
  }

  for (const iss of leanIssues) {
    seriesIdByIssueId.set(iss.id, iss.seriesId);
    const bucket = ensureSignalBucket(iss.seriesId);
    addUniqueValues(bucket.creators, splitCreators(iss.writer));
    addUniqueValues(bucket.creators, splitCreators(iss.penciller));
    addUniqueValues(bucket.characters, parseTagsJson(iss.characters));
    addUniqueValues(bucket.teams, parseTagsJson(iss.teams));
    if (iss.publisher) addUniqueValues(bucket.publishers, [iss.publisher]);
  }

  // Per-series boost from favorite or 4-5 star individual issues
  const issueBoostBySeries = new Map<string, number>();
  for (const im of issueMetaRows) {
    const sid = seriesIdByIssueId.get(im.issueId);
    if (!sid) continue;
    let boost = 0;
    if (im.isFavorite) boost += 2.5;
    if (im.rating !== null && im.rating >= 4) boost += im.rating === 5 ? 2.5 : 1.5;
    if (boost > 0) {
      issueBoostBySeries.set(sid, Math.min(8, (issueBoostBySeries.get(sid) ?? 0) + boost));
    }
  }

  // Build taste profile from favorites, high ratings, want-to-read, and read/active series
  const franchiseAffinity = new Map<string, AffinityEntry>();
  const characterAffinity = new Map<string, AffinityEntry>();
  const teamAffinity = new Map<string, AffinityEntry>();
  const creatorAffinity = new Map<string, AffinityEntry>();
  const publisherAffinity = new Map<string, AffinityEntry>();
  const mediaTypeAffinity = new Map<string, AffinityEntry>();

  let hasPersonalSignals = false;

  for (const s of input.allSeries) {
    const meta = input.userSeriesMetaById.get(s.id);
    const prog = input.progressBySeriesId.get(s.id);
    const issueBoost = issueBoostBySeries.get(s.id) ?? 0;

    // Skip low-rated series as positive seeds
    if (meta?.rating !== null && meta?.rating !== undefined && meta.rating <= 2) {
      continue;
    }

    let seedWeight = issueBoost;
    if (meta?.isFavorite) seedWeight += 5;
    if (meta?.rating === 5) seedWeight += 5;
    else if (meta?.rating === 4) seedWeight += 3.5;
    if (meta?.wantToRead) seedWeight += 1.5;
    if (prog && (prog.readIssueCount > 0 || prog.inProgressIssueCount > 0)) {
      seedWeight += 2.5;
      if (s.issueCount > 0 && prog.readIssueCount / s.issueCount >= 0.5) {
        seedWeight += 1;
      }
    }

    if (seedWeight <= 0) continue;
    hasPersonalSignals = true;

    if (s.franchiseGroup) {
      addAffinity(franchiseAffinity, s.franchiseGroup, seedWeight);
    }
    addAffinity(mediaTypeAffinity, s.mediaType, seedWeight);

    const sig = seriesSignals.get(s.id);
    if (sig) {
      for (const label of sig.publishers.values()) {
        addAffinity(publisherAffinity, label, seedWeight);
      }
      for (const label of sig.creators.values()) {
        addAffinity(creatorAffinity, label, seedWeight);
      }
      for (const label of sig.characters.values()) {
        addAffinity(characterAffinity, label, seedWeight);
      }
      for (const label of sig.teams.values()) {
        addAffinity(teamAffinity, label, seedWeight);
      }
    }
  }

  // Unread candidate series (has issues and zero read / in-progress)
  const unreadCandidates = input.allSeries.filter((s) => {
    if (s.issueCount <= 0) return false;
    const prog = input.progressBySeriesId.get(s.id);
    return !prog || (prog.readIssueCount === 0 && prog.inProgressIssueCount === 0);
  });

  if (unreadCandidates.length === 0) return [];

  const toHydratedSeries = (row: SeriesRow): Series => ({
    ...toSeriesDto(row),
    readIssueCount: 0,
    inProgressIssueCount: 0,
    progressPercent: 0,
    resumeIssueId: null,
    userMeta: input.userSeriesMetaById.get(row.id) ?? null,
  });

  const scored: Array<{ row: SeriesRow; score: number; reason: string }> = [];

  if (hasPersonalSignals) {
    for (const s of unreadCandidates) {
      const meta = input.userSeriesMetaById.get(s.id);
      if (meta?.rating !== null && meta?.rating !== undefined && meta.rating <= 2) {
        continue;
      }

      let totalScore = 0;
      let topComponent = 0;
      let topReason = 'Matches your favorites';

      const consider = (points: number, reason: string) => {
        if (points <= 0) return;
        totalScore += points;
        if (points > topComponent) {
          topComponent = points;
          topReason = reason;
        }
      };

      if (meta?.wantToRead) {
        consider(7.5, 'On your Want to Read list');
      }

      if (s.franchiseGroup) {
        const fHit = franchiseAffinity.get(normalizeFranchiseKey(s.franchiseGroup));
        if (fHit) {
          consider(Math.min(18, fHit.weight * 2.2), `More in ${s.franchiseGroup.trim()}`);
        }
      }

      const sig = seriesSignals.get(s.id);
      if (sig) {
        let bestCreator: AffinityEntry | null = null;
        let creatorSum = 0;
        for (const [k] of sig.creators.entries()) {
          const hit = creatorAffinity.get(k);
          if (hit) {
            creatorSum += hit.weight;
            if (!bestCreator || hit.weight > bestCreator.weight) bestCreator = hit;
          }
        }
        if (bestCreator) {
          consider(Math.min(14, creatorSum * 1.4), `By ${bestCreator.label}`);
        }

        let bestChar: AffinityEntry | null = null;
        let charSum = 0;
        for (const [k] of sig.characters.entries()) {
          const hit = characterAffinity.get(k);
          if (hit) {
            charSum += hit.weight;
            if (!bestChar || hit.weight > bestChar.weight) bestChar = hit;
          }
        }
        if (bestChar) {
          consider(Math.min(12, charSum * 1.2), `Features ${bestChar.label}`);
        }

        let bestTeam: AffinityEntry | null = null;
        let teamSum = 0;
        for (const [k] of sig.teams.entries()) {
          const hit = teamAffinity.get(k);
          if (hit) {
            teamSum += hit.weight;
            if (!bestTeam || hit.weight > bestTeam.weight) bestTeam = hit;
          }
        }
        if (bestTeam) {
          consider(Math.min(12, teamSum * 1.2), `Features ${bestTeam.label}`);
        }

        let bestPub: AffinityEntry | null = null;
        for (const [k] of sig.publishers.entries()) {
          const hit = publisherAffinity.get(k);
          if (hit && (!bestPub || hit.weight > bestPub.weight)) {
            bestPub = hit;
          }
        }
        if (bestPub) {
          consider(Math.min(6, bestPub.weight * 0.65), `From ${bestPub.label}`);
        }
      }

      const mediaHit = mediaTypeAffinity.get(s.mediaType.toLowerCase());
      if (mediaHit && totalScore > 0) {
        totalScore += Math.min(1.2, mediaHit.weight * 0.15);
      }

      if (totalScore >= 0.8) {
        // Gentle tie-breaker favoring illustrated runs with multiple issues
        const tieBonus = (s.coverIssueId || s.customCoverPath ? 0.25 : 0) + Math.min(0.4, s.issueCount * 0.02);
        scored.push({ row: s, score: totalScore + tieBonus, reason: topReason });
      }
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        b.row.issueCount - a.row.issueCount ||
        compareNatural(a.row.sortTitle, b.row.sortTitle)
    );
  }

  const picked: RecommendedSeriesItem[] = [];
  const pickedIds = new Set<string>();
  const franchiseCounts = new Map<string, number>();

  for (const item of scored) {
    if (picked.length >= limit) break;
    const fKey = item.row.franchiseGroup ? normalizeFranchiseKey(item.row.franchiseGroup) : null;
    if (fKey) {
      const count = franchiseCounts.get(fKey) ?? 0;
      if (count >= 3) continue;
      franchiseCounts.set(fKey, count + 1);
    }
    pickedIds.add(item.row.id);
    picked.push({
      series: toHydratedSeries(item.row),
      reason: item.reason,
    });
  }

  // Cold-start / sparse fallback: showcase notable unread series across varied franchises
  if (picked.length < Math.min(limit, 6)) {
    const fallbackPool = unreadCandidates
      .filter((s) => !pickedIds.has(s.id))
      .sort((a, b) => {
        const aHasCover = a.coverIssueId || a.customCoverPath ? 1 : 0;
        const bHasCover = b.coverIssueId || b.customCoverPath ? 1 : 0;
        if (bHasCover !== aHasCover) return bHasCover - aHasCover;
        if (b.issueCount !== a.issueCount) return b.issueCount - a.issueCount;
        return b.createdAt - a.createdAt || compareNatural(a.sortTitle, b.sortTitle);
      });

    for (const s of fallbackPool) {
      if (picked.length >= limit) break;
      const fKey = s.franchiseGroup ? normalizeFranchiseKey(s.franchiseGroup) : null;
      if (fKey) {
        const count = franchiseCounts.get(fKey) ?? 0;
        if (count >= 2) continue;
        franchiseCounts.set(fKey, count + 1);
      }
      pickedIds.add(s.id);
      const reason = s.franchiseGroup
        ? `Jump into ${s.franchiseGroup.trim()}`
        : s.publisher
          ? `Start a ${s.publisher} run`
          : s.issueCount > 1
            ? `${s.issueCount}-issue run ready to read`
            : 'Ready to explore';
      picked.push({
        series: toHydratedSeries(s),
        reason,
      });
    }
  }

  return picked;
}
