/**
 * Myriad Lives (万象众生) - Anti-Homogenization Diversity Analyzer
 * Analyzes NPC profiles, computes similarity fingerprints, and detects character homogenization.
 */

export class DiversityAnalyzer {
  /**
   * Tokenize string or array of strings into lowercase token set
   */
  static tokenize(input) {
    if (!input) return new Set();
    const set = new Set();
    const list = Array.isArray(input) ? input : [input];

    for (const item of list) {
      if (typeof item !== 'string') continue;
      // Split by common delimiters (commas, spaces, punctuation, Chinese punctuation)
      const words = item
        .toLowerCase()
        .split(/[\s,，、。；;：:!！?？《》（）()\[\]\-\/\\|]+/)
        .map(w => w.trim())
        .filter(w => w.length > 1);

      for (const w of words) set.add(w);
    }
    return set;
  }

  /**
   * Compute Jaccard similarity between two Sets
   */
  static jaccardSimilarity(setA, setB) {
    if (setA.size === 0 && setB.size === 0) return 0;
    let intersection = 0;
    for (const item of setA) {
      if (setB.has(item)) intersection++;
    }
    const union = setA.size + setB.size - intersection;
    return union === 0 ? 0 : intersection / union;
  }

  /**
   * Compute Euclidean distance between Big 5 personality dimensions
   * Returns similarity in [0, 1]
   */
  static personalitySimilarity(dimsA = {}, dimsB = {}) {
    const keys = ['extraversion', 'neuroticism', 'conscientiousness', 'agreeableness', 'openness'];
    let sumSq = 0;
    for (const k of keys) {
      const valA = (dimsA[k] !== undefined ? dimsA[k] : 50) / 100;
      const valB = (dimsB[k] !== undefined ? dimsB[k] : 50) / 100;
      sumSq += Math.pow(valA - valB, 2);
    }
    // Max distance in 5 dimensions of unit hypercube is sqrt(5) ≈ 2.236
    const dist = Math.sqrt(sumSq) / Math.sqrt(5);
    return Math.max(0, 1 - dist);
  }

  /**
   * Generate or extract fingerprint for an NPC
   */
  static extractFingerprint(npc) {
    const traits = (npc.personality && npc.personality.traits) || [];
    const speech = (npc.behavior && npc.behavior.speechStyle) || '';
    const goals = (npc.desiresAndBoundaries && npc.desiresAndBoundaries.goals) || [];
    const values = (npc.personality && npc.personality.values) || [];
    const occupation = (npc.identity && npc.identity.occupation) || '';
    const socialRole = (npc.identity && npc.identity.socialRole) || '';

    const traitTokens = this.tokenize([...traits, ...values]);
    const speechTokens = this.tokenize(speech);
    const goalTokens = this.tokenize(goals);
    const roleTokens = this.tokenize([occupation, socialRole]);

    const personalityDims = (npc.personality && npc.personality.dimensions) || {
      extraversion: 50,
      neuroticism: 50,
      conscientiousness: 50,
      agreeableness: 50,
      openness: 50,
    };

    return {
      npcId: npc.npcId,
      name: npc.identity ? npc.identity.name : 'Unknown',
      personalityDims,
      traitTokens,
      speechTokens,
      goalTokens,
      roleTokens,
    };
  }

  /**
   * Compare two NPCs and return detailed similarity breakdown
   */
  static compareNPCs(npcA, npcB) {
    const fpA = this.extractFingerprint(npcA);
    const fpB = this.extractFingerprint(npcB);

    const sPersonality = this.personalitySimilarity(fpA.personalityDims, fpB.personalityDims);
    const sTraits = this.jaccardSimilarity(fpA.traitTokens, fpB.traitTokens);
    const sSpeech = this.jaccardSimilarity(fpA.speechTokens, fpB.speechTokens);
    const sGoals = this.jaccardSimilarity(fpA.goalTokens, fpB.goalTokens);
    const sRole = this.jaccardSimilarity(fpA.roleTokens, fpB.roleTokens);

    // Weighted composite homogeneity index
    const homogeneityScore = (
      sPersonality * 0.35 +
      sTraits * 0.25 +
      sSpeech * 0.15 +
      sGoals * 0.15 +
      sRole * 0.10
    );

    return {
      npcAName: fpA.name,
      npcBName: fpB.name,
      score: Math.round(homogeneityScore * 100) / 100,
      details: {
        personality: Math.round(sPersonality * 100) / 100,
        traits: Math.round(sTraits * 100) / 100,
        speech: Math.round(sSpeech * 100) / 100,
        goals: Math.round(sGoals * 100) / 100,
        role: Math.round(sRole * 100) / 100,
      },
    };
  }

  /**
   * Analyze an NPC against an entire pool of existing NPCs
   * @param {Object} candidateNPC 
   * @param {Array<Object>} existingNPCs 
   * @param {number} threshold Default 0.70
   * @returns {{ passed: boolean, maxScore: number, conflicts: Array, suggestions: Array<string> }}
   */
  static analyzeAgainstPool(candidateNPC, existingNPCs = [], threshold = 0.70) {
    const pool = existingNPCs.filter(n => n.npcId !== candidateNPC.npcId);
    if (pool.length === 0) {
      return {
        passed: true,
        maxScore: 0,
        conflicts: [],
        suggestions: [],
      };
    }

    const conflicts = [];
    let maxScore = 0;

    for (const existing of pool) {
      const comp = this.compareNPCs(candidateNPC, existing);
      if (comp.score > maxScore) maxScore = comp.score;

      if (comp.score >= threshold) {
        conflicts.push(comp);
      }
    }

    const suggestions = [];
    if (conflicts.length > 0) {
      for (const c of conflicts) {
        if (c.details.personality >= 0.75) {
          suggestions.push(`与角色 [${c.npcBName}] 性格维度过分重合 (相似度 ${(c.details.personality * 100).toFixed(0)}%)。建议反转其心理反应机制或调整外向度/神经质取值。`);
        }
        if (c.details.speech >= 0.50) {
          suggestions.push(`与角色 [${c.npcBName}] 语言口吻雷同。建议定制差异化的口癖、用词习惯或说话节奏（如更简洁、冷淡、古风或学术派）。`);
        }
        if (c.details.goals >= 0.50) {
          suggestions.push(`与角色 [${c.npcBName}] 的欲望目标与动机过于相近。建议赋予其截然不同的个人执念或利益冲突。`);
        }
        if (c.details.role >= 0.70) {
          suggestions.push(`与角色 [${c.npcBName}] 身份职业重合。建议置于不同阵营或不同社会阶层。`);
        }
      }
    }

    return {
      passed: conflicts.length === 0,
      maxScore,
      conflicts,
      suggestions: [...new Set(suggestions)],
    };
  }
}
