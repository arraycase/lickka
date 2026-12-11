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

export const ITEM_KINDS = ["screen", "section", "component", "video"] as const;

/**
 * What a video shows (its `type`). "ui-interaction" is an animation you saved or uploaded
 * (Dribbble shots, GIFs, prototype recordings); the rest are recorded on captured websites.
 */
export const INTERACTION_TYPES = [
  { slug: "ui-interaction", label: "UI animation (saved or uploaded)" },
  { slug: "intro", label: "Page load" },
  { slug: "scroll-reveal", label: "Scroll reveal" },
  { slug: "hover", label: "Hover" },
  { slug: "click", label: "Click" },
  { slug: "carousel", label: "Carousel" },
  { slug: "cursor", label: "Cursor effect" },
  { slug: "transition", label: "Page transition" },
  { slug: "scroll", label: "Full-page scroll-through" },
  { slug: "upload", label: "Other uploaded clip" },
] as const;
export const INTERACTION_SLUGS = INTERACTION_TYPES.map((t) => t.slug) as [string, ...string[]];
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
  "flat",
  "skeuomorphic",
] as const;

/* ------------------------------------------------------------ Design type */

/**
 * What an image is, independent of where it came from. Each type has CLIP prompts: the
 * image is compared with them and the closest type wins (see src/lib/visual-classifier.ts).
 */
export const DESIGN_TYPE_DEFS = [
  { slug: "app-screen", label: "App Screen", prompts: ["a screenshot of a mobile app user interface", "an iPhone app screen UI design", "a mobile phone app UI with a tab bar and buttons"] },
  { slug: "website", label: "Website", prompts: ["a screenshot of a website landing page", "a marketing website homepage with a navigation bar and hero section", "a full web page design"] },
  { slug: "dashboard", label: "Dashboard & Web App", prompts: ["a dashboard web app interface with charts and tables", "a SaaS admin panel UI with a sidebar menu and data", "an analytics dashboard screenshot"] },
  { slug: "ui-kit", label: "UI Kit & Components", prompts: ["a UI kit sheet with rows of buttons, input fields, toggles and checkboxes", "a design system documentation page showing component variants", "a sticker sheet of many separate user interface components"] },
  { slug: "icon-set", label: "Icon Set", prompts: ["a set of icons arranged on a grid", "an icon pack with many small line icons", "a collection of app icons"] },
  { slug: "illustration", label: "Illustration", prompts: ["a digital illustration", "a flat vector illustration of a scene with characters", "a hand drawn illustration artwork"] },
  { slug: "3d-render", label: "3D Render", prompts: ["a 3D render", "a 3D rendered object with soft studio lighting", "a glossy 3D model scene"] },
  { slug: "branding", label: "Logo & Branding", prompts: ["a logo design", "a brand identity presentation with a logo, colors and typography", "a minimal logo mark on a plain background"] },
  { slug: "poster", label: "Poster & Graphic", prompts: ["a graphic design poster", "a social media graphic with bold typography", "a printed poster layout with large type"] },
  { slug: "photo", label: "Photo", prompts: ["a photograph", "a photo of people or a place", "a product photo"] },
  { slug: "typography", label: "Typography", prompts: ["a typography specimen showing a typeface", "a type specimen with the alphabet in one font", "lettering and type design"] },
  { slug: "wireframe", label: "Wireframe", prompts: ["a low fidelity wireframe made of grey boxes", "a UX wireframe with placeholder boxes and lines", "a black and white wireframe sketch of an interface"] },
] as const;
export type DesignType = (typeof DESIGN_TYPE_DEFS)[number]["slug"];
export const DESIGN_TYPES = DESIGN_TYPE_DEFS.map((d) => d.slug) as [DesignType, ...DesignType[]];

/**
 * Styles CLIP decides from the pixels. Colour styles (dark, light, colorful, monochrome,
 * gradient, photographic) are measured from the image instead.
 */
export const VISUAL_STYLE_DEFS: Array<{ slug: (typeof STYLE_TAGS)[number]; prompts: string[] }> = [
  { slug: "minimal", prompts: ["a minimalist design with lots of empty white space and very few elements", "an extremely simple, sparse and quiet layout"] },
  { slug: "bold", prompts: ["huge heavy bold typography filling the space", "a loud high-contrast design with oversized headlines"] },
  { slug: "playful", prompts: ["a playful cartoonish design with bouncy rounded shapes and bright colors", "a fun whimsical colorful design"] },
  { slug: "elegant", prompts: ["an elegant luxury design with thin refined serif typography and muted colors", "a sophisticated premium fashion aesthetic"] },
  { slug: "corporate", prompts: ["a conservative corporate business design in blue and grey", "a conventional enterprise look"] },
  { slug: "editorial", prompts: ["a magazine editorial layout with large serif headlines and columns of text", "a newspaper style page"] },
  { slug: "brutalist", prompts: ["brutalism: thick black borders, raw monospace text and harsh yellow blocks", "an anti-design layout with crude clashing blocks"] },
  { slug: "glassmorphism", prompts: ["frosted translucent glass panels floating over a blurred colorful gradient background", "glassmorphism with semi-transparent blurred cards"] },
  { slug: "neumorphism", prompts: ["neumorphism: soft extruded embossed shapes with inner and outer shadows on a light grey surface", "soft plastic embossed buttons"] },
  { slug: "flat", prompts: ["flat design: solid flat colors with no shadows, gradients or depth", "simple flat vector shapes in solid colors"] },
  { slug: "skeuomorphic", prompts: ["skeuomorphism imitating real materials like leather, wood, paper and brushed metal", "realistic photographic textures and knobs"] },
  { slug: "illustrated", prompts: ["a design decorated with custom drawn illustrations of people and scenes", "hand drawn illustration artwork as decoration"] },
  { slug: "3d", prompts: ["glossy 3D rendered objects with realistic lighting", "three dimensional rendered shapes"] },
  { slug: "retro", prompts: ["a retro vintage 70s, 80s or 90s aesthetic", "old-fashioned nostalgic graphic style"] },
  { slug: "futuristic", prompts: ["a futuristic sci-fi look with neon glow on a black background", "a cyberpunk high tech aesthetic"] },
  { slug: "pastel", prompts: ["soft pastel colors like baby pink, mint and lavender", "a gentle washed-out pastel palette"] },
];

/**
 * "Nothing special" anchor for styles: a style is only given when the image matches it
 * better than these descriptions of an ordinary design.
 */
export const PLAIN_STYLE_PROMPTS = [
  "an ordinary clean modern design",
  "a standard typical layout with nothing unusual about its style",
  "a generic professional design",
];

/* ------------------------------------------------------------ Labels */

const LABELS = new Map<string, string>();
for (const g of [...SCREEN_PATTERN_GROUPS, ...UI_ELEMENT_GROUPS, ...FLOW_GROUPS])
  for (const i of g.items) if (!LABELS.has(i.slug)) LABELS.set(i.slug, i.label);
for (const i of INTERACTION_TYPES) if (!LABELS.has(i.slug)) LABELS.set(i.slug, i.label);

export function labelOf(slug: string | null | undefined): string {
  if (!slug) return "";
  return LABELS.get(slug) ?? slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
