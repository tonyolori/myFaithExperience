/** The 14 prayer topics from the design, in pill order. */
export const TOPICS = [
  { slug: "anxiety", name: "Anxiety" },
  { slug: "fear", name: "Fear" },
  { slug: "doubt", name: "Doubt" },
  { slug: "loneliness", name: "Loneliness" },
  { slug: "purpose", name: "Purpose" },
  { slug: "anger", name: "Anger" },
  { slug: "temptation", name: "Temptation" },
  { slug: "forgiveness", name: "Forgiveness" },
  { slug: "relationships", name: "Relationships" },
  { slug: "low-self-esteem", name: "Low self-esteem" },
  { slug: "feeling-distant-from-god", name: "Feeling distant from God" },
  { slug: "grief", name: "Grief" },
  { slug: "identity", name: "Identity" },
  { slug: "healing", name: "Healing" },
] as const;

export type TopicSlug = (typeof TOPICS)[number]["slug"];

export function topicName(slug: string): string {
  return TOPICS.find((t) => t.slug === slug)?.name ?? slug;
}

export function isTopicSlug(slug: string): slug is TopicSlug {
  return TOPICS.some((t) => t.slug === slug);
}
