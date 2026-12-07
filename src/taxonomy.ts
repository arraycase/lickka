/**
 * Controlled vocabularies, organised the way Mobbin organises its library:
 * apps/sites → screens (tagged with screen patterns + UI elements) → flows.
 *
 * Values are stored as slugs; labels are for display. Claude must pick from these lists
 * (enforced via structured outputs), so filters stay consistent. Extend freely.
 */

export const PLATFORMS = ["ios", "android", "web", "unknown"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const FIDELITIES = ["real-device", "design-file", "inspiration"] as const;
export type Fidelity = (typeof FIDELITIES)[number];

export const ITEM_KINDS = ["screen", "section", "component"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const SOURCE_KINDS = ["website", "image", "upload", "app", "figma"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export type Entry = { slug: string; label: string };
export type Group = { group: string; items: Entry[] };

const slugify = (s: string) =>
  s.toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** `"Label"` or `"slug=Label"` */
function groups(def: Record<string, string[]>): Group[] {
  return Object.entries(def).map(([group, list]) => ({
    group,
    items: list.map((e) => {
      const i = e.indexOf("=");
      return i > 0 ? { slug: e.slice(0, i), label: e.slice(i + 1) } : { slug: slugify(e), label: e };
    }),
  }));
}
const slugsOf = (g: Group[]) => [...new Set(g.flatMap((x) => x.items.map((i) => i.slug)))];

/* ------------------------------------------------------------ App categories */

export const APP_CATEGORIES = [
  "AI",
  "Business",
  "Communication",
  "Crypto & Web3",
  "Design",
  "Developer Tools",
  "Education",
  "Entertainment",
  "Finance",
  "Food & Drink",
  "Games",
  "Health & Fitness",
  "Lifestyle",
  "Marketing",
  "Medical",
  "Music & Audio",
  "News",
  "Photo & Video",
  "Productivity",
  "Real Estate",
  "Shopping",
  "Social",
  "Sports",
  "Travel & Transportation",
  "Utilities",
  "Other",
] as const;

/* ------------------------------------------------------------ Screen patterns */

export const SCREEN_PATTERN_GROUPS = groups({
  "New User Experience": [
    "Splash Screen",
    "Welcome & Get Started",
    "Onboarding",
    "Signup",
    "Account Setup",
    "Verification",
    "Guided Tour & Tutorial",
    "landing=Landing Page",
  ],
  "Account Management": [
    "Login",
    "Forgot Password",
    "My Account & Profile",
    "Settings & Preferences",
    "Delete & Deactivate Account",
    "Admin Dashboard",
  ],
  "Commerce & Finance": [
    "Pricing",
    "Subscription & Paywall",
    "Checkout",
    "shopping-cart=Shopping Cart",
    "Payment Method",
    "Billing",
    "Order Confirmation",
    "Order Detail",
    "Order History",
    "Shop & Storefront",
    "Promotions & Rewards",
    "Wallet & Balance",
  ],
  Content: [
    "Home",
    "Browse & Discover",
    "News Feed",
    "Product Detail",
    "Article Detail",
    "Post Detail",
    "Event Detail",
    "Recipe Detail",
    "Song & Podcast Detail",
    "TV Show & Movie Detail",
    "Class & Lesson Detail",
    "Note Detail",
    "Goal & Task",
    "Emails & Messages",
    "Stories",
    "Quiz",
    "Docs",
    "Blog",
    "About",
    "Other Content",
  ],
  Data: ["Dashboard", "Charts", "Progress", "Form", "Activity Log", "Kanban Board", "Table View"],
  Social: [
    "Social Feed",
    "Chat Detail",
    "Comments",
    "Notifications",
    "Followers & Following",
    "User & Group Profile",
    "Groups & Community",
    "Reviews & Ratings",
    "Leaderboard",
    "Achievements & Awards",
    "Invite Teammates",
  ],
  Communication: [
    "Empty State",
    "Error",
    "Loading",
    "Confirmation",
    "Acknowledgement & Success",
    "Feature Info",
    "Feedback",
    "Help & Support",
    "Permission",
    "Privacy Policy",
    "Terms & Conditions",
    "Action & Option",
    "Suggestions & Similar Items",
    "Contact",
  ],
  Actions: [
    "Search",
    "Filter & Sort",
    "Add & Create",
    "Edit",
    "Delete",
    "Share",
    "Save",
    "Select",
    "Schedule",
    "Upload & Download",
    "Import & Export",
    "Publish",
    "Invite & Refer Friends",
    "Favorite & Pin",
    "Like & Upvote",
    "Follow & Subscribe",
    "Flag & Report",
    "Transfer & Send Money",
    "Reorder",
    "Cancel",
  ],
  "User Collections": ["Bookmarks & Collections", "Playlists", "Downloads & Offline", "Trash & Archive"],
  Utility: [
    "Map",
    "Calendar",
    "Camera & Scanner",
    "Media Editor",
    "Video Player",
    "Audio Player",
    "AI Chat",
    "Call",
    "Date & Time",
    "Timer & Clock",
    "Location & Address",
    "Command Palette",
    "Canvas",
    "Code Editor",
    "Timeline & History",
  ],
  Misc: ["Dark Mode", "Misc"],
});
export const SCREEN_PATTERNS = slugsOf(SCREEN_PATTERN_GROUPS) as [string, ...string[]];

/* ------------------------------------------------------------ UI elements */

export const UI_ELEMENT_GROUPS = groups({
  Control: [
    "Button",
    "Icon Button",
    "Text Field",
    "Search Bar",
    "Select",
    "Checkbox",
    "Radio Button",
    "Switch",
    "Slider",
    "Stepper",
    "Segmented Control",
    "Tab",
    "Date Picker",
    "Time Picker",
    "Color Picker",
    "File Upload",
    "Link",
    "Pagination",
    "Breadcrumbs",
    "Accordion",
    "Rating Control",
    "Floating Action Button",
    "Tile",
    "Form",
  ],
  View: [
    "Card",
    "Badge",
    "Chip",
    "Banner",
    "Carousel",
    "Gallery",
    "Stacked List",
    "Table",
    "Chart",
    "Divider",
    "Progress Indicator",
    "Loading Indicator",
    "Skeleton",
    "Status Dot",
    "Tab Bar",
    "Top Navigation Bar",
    "Side Navigation",
    "Toolbar",
    "Map Pin",
    "Tree",
  ],
  Overlay: [
    "Dialog",
    "Bottom Sheet",
    "Action Sheet",
    "Drawer",
    "Dropdown Menu",
    "Context Menu",
    "Popover",
    "Tooltip",
    "Toast",
    "Coach Marks",
    "Full Screen Overlay",
  ],
  Imagery: ["Avatar", "Icon", "Illustration", "Logo", "Photo"],
  /** Web page sections, extracted from the DOM of captured sites. */
  "Page Sections": [
    "navigation=Navigation",
    "hero=Hero",
    "logo-cloud=Logo Cloud",
    "features=Features",
    "feature-detail=Feature Detail",
    "how-it-works=How It Works",
    "stats=Stats",
    "testimonials=Testimonials",
    "social-proof=Social Proof",
    "pricing=Pricing",
    "comparison=Comparison",
    "faq=FAQ",
    "cta=Call to Action",
    "newsletter=Newsletter",
    "integrations=Integrations",
    "team=Team",
    "blog-list=Blog List",
    "contact=Contact",
    "content=Content",
    "footer=Footer",
  ],
});
export const UI_ELEMENTS = slugsOf(UI_ELEMENT_GROUPS) as [string, ...string[]];

const SECTION_GROUP = UI_ELEMENT_GROUPS.find((g) => g.group === "Page Sections")!;
/** Types for `section` items (web page sections). */
export const SECTION_TYPES = [...SECTION_GROUP.items.map((i) => i.slug), "other"] as unknown as [string, ...string[]];
/** Types for `component` items. */
export const COMPONENT_TYPES = [
  ...UI_ELEMENT_GROUPS.filter((g) => g !== SECTION_GROUP).flatMap((g) => g.items.map((i) => i.slug)),
  "other",
] as unknown as [string, ...string[]];

/* ------------------------------------------------------------ Flows */

export const FLOW_GROUPS = groups({
  "New User Experience": [
    "Onboarding",
    "Creating Account",
    "Interactive Onboarding",
    "Onboarding Questionnaire",
    "Browsing Tutorial",
  ],
  "Account Management": [
    "Logging In",
    "Logging Out",
    "Resetting Password",
    "Editing Profile",
    "Switching Account",
    "Deleting & Deactivating Account",
  ],
  "Commerce & Finance": [
    "Checkout",
    "Adding to Cart",
    "Purchasing & Ordering",
    "Subscribing & Upgrading",
    "Canceling Subscription",
    "Booking & Reserving",
    "Canceling Order & Refunding",
    "Transferring Money",
    "Redeeming",
  ],
  Content: [
    "Searching & Finding",
    "Filtering & Sorting",
    "Adding & Creating",
    "Editing & Updating",
    "Deleting & Removing",
    "Saving to Collection",
    "Uploading & Downloading",
    "Importing & Exporting",
    "Publishing",
    "Watching Video",
    "Listening to Audio",
    "Taking Photos",
    "Browsing",
  ],
  Social: [
    "Chatting & Sending Messages",
    "Commenting & Replying",
    "Following & Subscribing",
    "Inviting Teammates & Friends",
    "Reviewing & Rating",
    "Liking & Upvoting",
    "Sharing",
    "Reporting",
  ],
  Misc: ["Setting Up", "Connecting & Linking", "Enabling & Disabling", "Switching to Dark Mode", "Verifying", "Misc"],
});
export const FLOW_TYPES = slugsOf(FLOW_GROUPS) as [string, ...string[]];

/* ------------------------------------------------------------ Style */

export const STYLE_TAGS = [
  "minimal",
  "bold",
  "playful",
  "elegant",
  "corporate",
  "editorial",
  "brutalist",
  "glassmorphism",
  "neumorphism",
  "gradient",
  "illustrated",
  "photographic",
  "3d",
  "dark",
  "light",
  "colorful",
  "monochrome",
  "pastel",
  "retro",
  "futuristic",
  "dense",
  "airy",
  "native-ios",
  "material",
] as const;

/* ------------------------------------------------------------ Labels */

const LABELS = new Map<string, string>();
for (const g of [...SCREEN_PATTERN_GROUPS, ...UI_ELEMENT_GROUPS, ...FLOW_GROUPS])
  for (const i of g.items) if (!LABELS.has(i.slug)) LABELS.set(i.slug, i.label);

export function labelOf(slug: string | null | undefined): string {
  if (!slug) return "";
  return LABELS.get(slug) ?? slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
