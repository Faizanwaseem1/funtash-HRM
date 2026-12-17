export const AVATAR_TONES = ['purple', 'blue', 'green', 'orange'];

export function toneForPerson(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}
export type Employee = {
  id: string;
  dbId?: number;
  name: string;
  fatherName: string;
  cnic: string;
  dob: string;
  maritalStatus: 'Single' | 'Married' | 'Other';
  gender?: string;
  nationality?: string;
  bloodGroup?: string;
  address: string;
  permanentAddress?: string;
  workingEmail: string;
  phone: string;
  whatsapp: string;
  whatsappVerified: 'Verified' | 'Pending' | 'Not Verified';
  teamsId: string;
  company: string;
  designation: string;
  department: string;
  branch?: string;
  reportingManagerId?: number | null;
  reportingManagerName?: string;
  category: 'Permanent' | 'Probation' | 'Contractual' | 'Internee' | 'Part-time' | 'Not configured';
  joined: string;
  probationEndDate?: string;
  confirmationDate?: string;
  shiftStart?: string;
  shiftEnd?: string;
  highestDegree: string;
  educationVerified: 'Verified' | 'Pending' | 'Rejected';
  nadraVerified: boolean;
  documents: {
    cnicDoc?: string;
    educationDoc?: string;
    experienceDoc?: string;
  };
  emergencyContact: {
    name: string;
    relation: string;
    phone: string;
    whatsapp: string;
  };
  status: 'Active' | 'Inactive' | 'active' | 'probation' | 'inactive' | 'resigned' | 'terminated' | 'suspended';
  initials: string;
  tone: string;
  portalPassword?: string;
  /** /api/employees/photo?id=..&v=.. or '' when no photo. */
  photoUrl?: string;
};

export type AnnouncementCategory = 'Office Closure' | 'Birthday' | 'Salary Increment' | 'Policy' | 'General' | 'Other';

export type AnnouncementItem = {
  id: string;
  category: AnnouncementCategory;
  title: string;
  body: string;
  audience: string;
  channels: ('HRM' | 'Email' | 'WhatsApp' | 'Teams')[];
  isOfficeClosure: boolean;
  isPaid: boolean;
  closureDays?: number;
  startDate?: string;
  endDate?: string;
  publishedBy: string;
  publishedRole: string;
  publishedAt: string;
  company: string;
  isPinned?: boolean;
};

export type Modal = 'employee' | 'designation' | 'company' | 'announcement' | null;

export type DesignationItem = {
  id: string;
  name: string;
  department: string;
  category: 'Technical' | 'Management' | 'Creative' | 'Operations' | 'Internee';
  description?: string;
  status: 'Active' | 'Archived';
};

export type EmployeeApi = {
  id: number;
  employee_code: string;
  biometric_code: string | null;
  full_name: string;
  status: string;
  joined_at: string;
  company_name: string;
  personal_email: string;
  working_email: string;
  phone: string;
  whatsapp: string | null;
  whatsapp_verified: number;
  father_name: string;
  cnic: string;
  date_of_birth: string;
  marital_status: string | null;
  address: string;
  highest_degree: string | null;
  education_verified: number;
  nadra_verified: number;
  emergency_name: string;
  emergency_relation: string;
  emergency_phone: string;
  employment_category: string;
  designation_name: string | null;
  department: string | null;
  category: string | null;
};
export type PunchApi = {
  id: number;
  employee_code: string;
  full_name: string | null;
  photo_url?: string;
  biometric_code: string;
  punch_type: 'IN' | 'OUT';
  punched_at: number;
  device_name: string;
   company_name?: string;
  recognition_status?: string;
    location?: string;

};

export type PunchStats = {
  recognized: number;
  unmatched: number;
  firstPunch: number | null;
  lastPunch: number | null;
};

export type BroadcastResult = {
  accepted: number;
  failed: number;
  skipped: number;
  message: string;
};

export type BiometricDeviceRecord = {
  id: number;
  companyId: number;
  companyName: string;
  name: string;
  brand: string;
  model: string;
  deviceType: string;
  host: string;
  port: number | null;
  protocol: string;
  machineId: number | null;
  username: string | null;
  hasPassword?: boolean;
  hasCommunicationKey?: boolean;
  apiBaseUrl: string | null;
  hasApiKey?: boolean;
  adapterType: string;
  connectionMode: string;
  status: string;
  lastSeenAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  timeoutMs: number;
  syncIntervalSeconds: number;
  location: string | null;
  credentialRef?: string;
  apiKeyRef?: string;
  isEnabled?: boolean;
  updatedAt?: string;
  lastCommunicationAt?: string;
  failureReason?: string | null;
  additionalConfig?: Record<string, unknown>;
};

export type DeviceDraft = {
  id?: number;
  companyId: number;
  name: string;
  brand: string;
  model: string;
  deviceType: string;
  host: string;
  port: string;
  protocol: string;
  machineId: number | null;
  username: string | null;
  password?: string;
  communicationKey?: string;
  apiBaseUrl: string | null;
  apiKey?: string;
  adapterType: string;
  connectionMode: string;
  timeoutMs: string;
  syncIntervalSeconds: string;
  location: string | null;
  additionalParameters: string;
};

export const DEPARTMENT_DESIGNATIONS: Record<string, string[]> = {
  Engineering: [
    'Junior Web Developer',
    'Full Stack Developer',
    'MERN Stack Developer',
    'Mobile App Developer',
    'Web Developer Intern',
    'Mobile App Developer Intern',
    'MERN Stack Intern',
  ],
  Product: [
    'Associate Product Manager',
    'Product Manager',
    'Product Management Intern',
  ],
  Design: [
    'UI/UX Designer',
    'Motion Graphics & Animator',
    'Senior Product Designer',
    'UI/UX Design Intern',
    'Graphic & Motion Design Intern',
  ],
  'Human Resource (HR)': [
    'HR & Operations Lead',
  ],
  Sales: [
    'Sales Manager',
    'Business Development Executive (BDE)',
    'Lead Generation & Sales Associate',
    'Sales & Business Development Intern',
  ],
};

export const seedDesignations: DesignationItem[] = [
  { id: 'DES-001', name: 'Junior Web Developer', department: 'Engineering', category: 'Technical', status: 'Active', description: 'Frontend and web application development' },
  { id: 'DES-002', name: 'Full Stack Developer', department: 'Engineering', category: 'Technical', status: 'Active', description: 'End-to-end full stack architecture and API development' },
  { id: 'DES-003', name: 'MERN Stack Developer', department: 'Engineering', category: 'Technical', status: 'Active', description: 'MongoDB, Express, React, Node.js specialist' },
  { id: 'DES-004', name: 'Mobile App Developer', department: 'Engineering', category: 'Technical', status: 'Active', description: 'Cross-platform mobile applications (Flutter / React Native)' },
  { id: 'DES-005', name: 'Web Developer Intern', department: 'Engineering', category: 'Internee', status: 'Active', description: 'Web development internship training program' },
  { id: 'DES-006', name: 'Mobile App Developer Intern', department: 'Engineering', category: 'Internee', status: 'Active', description: 'Mobile app development internship training program' },
  { id: 'DES-007', name: 'MERN Stack Intern', department: 'Engineering', category: 'Internee', status: 'Active', description: 'MERN stack internship training program' },
  { id: 'DES-008', name: 'Associate Product Manager', department: 'Product', category: 'Management', status: 'Active', description: 'Product lifecycle assistance, user stories and backlog' },
  { id: 'DES-009', name: 'Product Manager', department: 'Product', category: 'Management', status: 'Active', description: 'End-to-end product strategy, roadmaps and stakeholder alignment' },
  { id: 'DES-010', name: 'Product Management Intern', department: 'Product', category: 'Internee', status: 'Active', description: 'Product management training and research internship' },
  { id: 'DES-011', name: 'UI/UX Designer', department: 'Design', category: 'Creative', status: 'Active', description: 'User interfaces, wireframing, component design systems' },
  { id: 'DES-012', name: 'Motion Graphics & Animator', department: 'Design', category: 'Creative', status: 'Active', description: 'Motion graphics, brand animation and video assets' },
  { id: 'DES-013', name: 'Senior Product Designer', department: 'Design', category: 'Creative', status: 'Active', description: 'Advanced UX research, design systems and design leadership' },
  { id: 'DES-014', name: 'UI/UX Design Intern', department: 'Design', category: 'Internee', status: 'Active', description: 'UI/UX design internship training' },
  { id: 'DES-015', name: 'Graphic & Motion Design Intern', department: 'Design', category: 'Internee', status: 'Active', description: 'Visual design and animation internship' },
  { id: 'DES-016', name: 'HR & Operations Lead', department: 'Human Resource (HR)', category: 'Operations', status: 'Active', description: 'Talent management, payroll supervision and office operations' },
  { id: 'DES-017', name: 'Sales Manager', department: 'Sales', category: 'Management', status: 'Active', description: 'Sales pipeline supervision, revenue growth and client relations' },
  { id: 'DES-018', name: 'Business Development Executive (BDE)', department: 'Sales', category: 'Operations', status: 'Active', description: 'B2B outreach, client acquisition and proposal management' },
  { id: 'DES-019', name: 'Lead Generation & Sales Associate', department: 'Sales', category: 'Operations', status: 'Active', description: 'Outbound prospecting, lead qualification and CRM updates' },
  { id: 'DES-020', name: 'Sales & Business Development Intern', department: 'Sales', category: 'Internee', status: 'Active', description: 'Sales and business development training internship' },
];

export const primaryNav = [
  ['Overview', '⌂'],
  ['Employees', '♙'],
  ['Attendance', '◷'],
  ['Payroll', '▣'],
  ['Leave', '◇'],
  ['Performance', '★'],
  ['Announcements', '◫'],
];

export const managementNav = [
  ['Companies', '▦'],
  ['Designations', '◇'],
  ['Holidays', '○'],
  ['Biometric Devices', '⌁'],
  ['Inventory', '⧉'],
  ['Users & Access', '🔐'],
];

export const seedEmployees: Employee[] = [];

export const seedAnnouncements: AnnouncementItem[] = [
  {
    id: 'ANN-001',
    category: 'Office Closure',
    title: 'Office Closure — 7 Days Eid Holidays (Paid Salary)',
    body: 'The office will remain closed for 7 days. All announced closure days are counted as paid salary days with zero attendance deduction.',
    audience: 'All companies',
    channels: ['HRM', 'Email', 'WhatsApp', 'Teams'],
    isOfficeClosure: true,
    isPaid: true,
    closureDays: 7,
    publishedBy: 'HR Administration',
    publishedRole: 'HR Office',
    publishedAt: 'Published',
    company: 'All companies',
    isPinned: true,
  },
  {
    id: 'ANN-002',
    category: 'Policy',
    title: 'Attendance & Deduction Policy',
    body: 'Standard Shift: 9:00 AM — 6:00 PM | Break: 1:15 PM — 2:15 PM. Late arrival deductions apply per-minute after the configured grace period.',
    audience: 'All employees',
    channels: ['HRM', 'Email', 'Teams'],
    isOfficeClosure: false,
    isPaid: false,
    publishedBy: 'HR Administration',
    publishedRole: 'HR Office',
    publishedAt: 'Published',
    company: 'Funtash Technologies',
    isPinned: false,
  },
];

export type CompanyInfo = {
  id: string;
  name: string;
  website: string;
  logo: string;
  initials: string;
  location: string;
};

/**
 * Company identity (name, logo, website) comes from the database via /api/companies.
 * registerCompanies() is called whenever the company list is loaded; getCompanyDetails() reads from it.
 * Nothing about specific companies is hardcoded here any more.
 */
const companyRegistry = new Map<string, CompanyInfo>();

function slugOf(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'company';
}

function initialsFor(name: string) {
  return name.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'CO';
}

export function registerCompanies(
  list: { id?: number | string; name: string; logoUrl?: string | null; website?: string | null; address?: string | null; logo?: string }[],
) {
  for (const c of list) {
    if (!c?.name) continue;
    companyRegistry.set(c.name.trim().toLowerCase(), {
      id: c.id != null ? String(c.id) : slugOf(c.name),
      name: c.name,
      website: c.website || '',
      logo: c.logoUrl || '',
      initials: c.logo && c.logo.length <= 3 ? c.logo : initialsFor(c.name),
      location: c.address || '',
    });
  }
}

export function getCompanyDetails(companyName?: string): CompanyInfo {
  const name = (companyName || '').trim();
  const hit = name ? companyRegistry.get(name.toLowerCase()) : undefined;
  if (hit) return hit;
  if (!name && companyRegistry.size) return companyRegistry.values().next().value as CompanyInfo;
  return { id: slugOf(name || 'company'), name: name || 'Company', website: '', logo: '', initials: initialsFor(name || 'Company'), location: '' };
}

/** Image source for a company logo; falls back to a generated initials badge (never another company's logo). */
export function companyLogoSrc(info: CompanyInfo, absolute = false): string {
  if (info.logo) {
    if (absolute && info.logo.startsWith('/') && typeof window !== 'undefined') return window.location.origin + info.logo;
    return info.logo;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="32" fill="#382665"/><text x="80" y="100" font-family="Arial,Helvetica,sans-serif" font-size="64" font-weight="700" fill="#ffffff" text-anchor="middle">${info.initials.replace(/[<>&"]/g, '')}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export interface CompanyItem {
  id: number | string;
  name: string;
  address: string;
  logo?: string;
  logoKey?: string;
  logoUrl?: string | null;
  focalPersonName: string;
  focalPersonEmail: string;
  ownerEmail?: string;
  hrEmail?: string;
  phone: string;
  website?: string;
  isActive: boolean;
  isPrimary?: boolean;
  parentCompanyId?: number | null;
  allocatedEmployees?: number | null;
  employeeCount?: number;
  createdAt?: string | number;
}

export const seedCompanies: CompanyItem[] = [
  {
    id: 1,
    name: 'Funtash Technologies',
    address: 'Islamabad HQ',
    logo: 'FT',
    focalPersonName: 'HR Administrator',
    focalPersonEmail: 'hrfuntash@gmail.com',
    ownerEmail: 'ahmadaziz764@gmail.com',
    hrEmail: 'hrfuntash@gmail.com',
    phone: '+92 51 000 0000',
    website: 'https://funtashtech.com',
    isActive: true,
    isPrimary: true,
    employeeCount: 20,
  },
  {
    id: 2,
    name: 'Grape Technology',
    address: 'Rawalpindi Office',
    logo: 'GT',
    focalPersonName: 'Operations Lead',
    focalPersonEmail: 'hrgrapetechnologies@gmail.com',
    ownerEmail: 'hamzamalik36@gmail.com',
    hrEmail: 'hrgrapetechnologies@gmail.com',
    phone: '+92 51 111 2233',
    website: 'https://grapetech.io',
    isActive: true,
    isPrimary: false,
    employeeCount: 0,
  },
];

export interface MeetingRoom {
  id: string;
  title: string;
  roomCode: string;
  department: string;
  hostName: string;
  hostRole: 'admin' | 'employee';
  description?: string;
  isPasswordProtected?: boolean;
  pinCode?: string;
  isPermanent?: boolean;
  createdAt: string;
  activeCount?: number;
    _isCreator?: boolean;

}

export const seedMeetingRooms: MeetingRoom[] = [
  {
    id: 'room-1',
    title: 'Company General Lounge',
    roomCode: 'funtash-all-hands-lounge',
    department: 'General / All Staff',
    hostName: 'HR Administration',
    hostRole: 'admin',
    description: 'Open company-wide meeting room for announcements, townhalls, and social catchups.',
    isPermanent: true,
    createdAt: '2026-08-01',
    activeCount: 0,
  },
  {
    id: 'room-2',
    title: 'Engineering Daily Standup',
    roomCode: 'funtash-engineering-sync',
    department: 'Engineering & IT',
    hostName: 'Lead Architect',
    hostRole: 'admin',
    description: 'Daily morning standups, sprint reviews, architectural discussions, and code walkthroughs.',
    isPermanent: true,
    createdAt: '2026-08-10',
    activeCount: 0,
  },
  {
    id: 'room-3',
    title: 'HR Candidate Interview Room',
    roomCode: 'funtash-talent-interview',
    department: 'Human Resources',
    hostName: 'Talent Acquisition Lead',
    hostRole: 'admin',
    description: 'External candidate screening, technical interviews, and onboarding orientation.',
    isPermanent: true,
    createdAt: '2026-08-15',
    activeCount: 0,
  },
  {
    id: 'room-4',
    title: 'Product & Design Review',
    roomCode: 'funtash-product-design-room',
    department: 'Design & UX',
    hostName: 'Design Lead',
    hostRole: 'admin',
    description: 'Figma walkthroughs, UI/UX critiques, and feature roadmap planning sessions.',
    isPermanent: true,
    createdAt: '2026-08-20',
    activeCount: 0,
  },
];

