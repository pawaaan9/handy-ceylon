/** Pages of the admin panel, so records link to each other the same way everywhere. */
export const adminLinks = {
  application: (uid: string) => `/admin/technician-applications/${uid}`,
  technician: (uid: string) => `/admin/technicians/${uid}`,
  customer: (uid: string) => `/admin/customers/${uid}`,
  request: (id: string) => `/admin/requests/${id}`,
  job: (id: string) => `/admin/jobs/${id}`,
  payment: (bookingId: string) => `/admin/payments/${bookingId}`,
  supportCase: (id: string) => `/admin/support/${id}`,
  review: (id: string) => `/admin/reviews/${id}`,
  messageReport: (id: string) => `/admin/reports/${id}`,
  category: (id: string) => `/admin/catalogue/${id}`,
} as const;
