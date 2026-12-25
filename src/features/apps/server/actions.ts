import "server-only";

import * as addresses from "@/features/addresses/server/actions";
import * as auth from "@/features/auth/server/actions";
import * as bookings from "@/features/bookings/server/actions";
import * as customers from "@/features/customers/server/actions";
import * as messages from "@/features/messages/server/actions";
import * as notifications from "@/features/notifications/server/actions";
import * as payments from "@/features/payments/server/actions";
import * as requests from "@/features/requests/server/actions";
import * as reviews from "@/features/reviews/server/actions";
import * as support from "@/features/support/server/actions";
import * as technicians from "@/features/technicians/server/actions";
import * as users from "@/features/users/server/actions";
import { setLanguageAction } from "@/i18n/actions";
import type { ActionResult } from "@/lib/action-result";

import type { Access } from "./respond";
import { startAppSession } from "./session";

export type AppAction = { access: Access; run: (values: unknown) => Promise<ActionResult<unknown>> };

const customer = (run: AppAction["run"]): AppAction => ({ access: ["customer"], run });
const technician = (run: AppAction["run"]): AppAction => ({ access: ["technician"], run });
const both = (run: AppAction["run"]): AppAction => ({ access: ["customer", "technician"], run });

/**
 * Everything the phone apps can do: the website's own Server Actions, by name.
 * An action that isn't listed can't be reached from an app, and no
 * administrator's action ever is. Each one checks the person and what they
 * sent again itself; `access` only answers sooner and more clearly.
 */
export const appActions: Readonly<Record<string, AppAction>> = {
  // Signing up and in
  startSession: { access: "anyone", run: startAppSession },
  signUp: { access: "anyone", run: auth.signUpAction },
  requestPasswordReset: { access: "anyone", run: auth.requestPasswordResetAction },
  completeProfile: { access: "signed-in", run: auth.completeProfileAction },
  requestVerificationEmail: { access: "signed-in", run: auth.requestVerificationEmailAction },
  syncLinkedEmail: { access: "signed-in", run: () => auth.syncLinkedEmailAction() },
  setLanguage: { access: "signed-in", run: setLanguageAction },

  // The account
  updateCustomerProfile: customer(customers.updateCustomerProfileAction),
  setProfilePhoto: both(users.setProfilePhotoAction),
  removeProfilePhoto: both(() => users.removeProfilePhotoAction()),
  createAddress: customer(addresses.createAddressAction),
  updateAddress: customer((values) => {
    const { addressId, ...input } = (values ?? {}) as { addressId?: unknown };
    return addresses.updateAddressAction(addressId, input);
  }),
  deleteAddress: customer(addresses.deleteAddressAction),
  setDefaultAddress: customer(addresses.setDefaultAddressAction),
  markNotificationsRead: both(notifications.markNotificationsReadAction),

  // Asking for a service
  createServiceRequest: customer(requests.createServiceRequestAction),
  cancelServiceRequest: customer(requests.cancelServiceRequestAction),
  selectVisitOffer: customer(bookings.selectVisitOfferAction),
  selectRemoteQuotation: customer(bookings.selectRemoteQuotationAction),

  // Answering a request
  setAvailability: technician(bookings.setAvailabilityAction),
  acceptUrgentRequest: technician(bookings.acceptUrgentRequestAction),
  declineRequest: technician(bookings.declineRequestAction),
  submitVisitOffer: technician(bookings.submitVisitOfferAction),
  withdrawVisitOffer: technician(bookings.withdrawVisitOfferAction),
  submitRemoteQuotation: technician(bookings.submitRemoteQuotationAction),
  withdrawRemoteQuotation: technician(bookings.withdrawRemoteQuotationAction),

  // The job
  bookingStep: both(bookings.bookingStepAction),
  submitQuotation: technician(bookings.submitQuotationAction),
  decideQuotation: customer(bookings.decideQuotationAction),
  cancelBooking: both(bookings.cancelBookingAction),
  requestReschedule: both(bookings.requestRescheduleAction),
  respondReschedule: both(bookings.respondRescheduleAction),
  withdrawReschedule: both(bookings.withdrawRescheduleAction),
  requestCompletion: technician(bookings.requestCompletionAction),
  withdrawCompletion: technician(bookings.withdrawCompletionAction),
  confirmCompletion: customer(bookings.confirmCompletionAction),
  disputeCompletion: customer(bookings.disputeCompletionAction),
  submitReview: customer(reviews.submitReviewAction),
  editReview: customer(reviews.editReviewAction),
  reportReview: both(reviews.reportReviewAction),

  // Money
  startCheckout: customer(payments.startCheckoutAction),
  refreshPayment: customer(payments.refreshPaymentAction),
  simulatePayment: customer(payments.simulatePaymentAction),
  reportCash: technician(payments.reportCashAction),
  respondCash: both(payments.respondCashAction),
  requestRefund: customer(payments.requestRefundAction),

  // Talking to each other, and to Handy Ceylon
  sendMessage: both(messages.sendMessageAction),
  markConversationRead: both(messages.markConversationReadAction),
  setBlock: both(messages.setBlockAction),
  reportConversation: both(messages.reportConversationAction),
  openCase: customer(support.openCaseAction),
  replyToCase: both(support.replyToCaseAction),
  withdrawCase: customer(support.withdrawCaseAction),

  // Becoming and being a technician
  submitTechnicianApplication: customer(technicians.submitTechnicianApplicationAction),
  discardDocument: both(technicians.discardDocumentAction),
  updateTechnicianContact: technician(technicians.updateTechnicianContactAction),
  updateTechnicianAbout: technician(technicians.updateTechnicianAboutAction),
  updateTechnicianServices: technician(technicians.updateTechnicianServicesAction),
  updateTechnicianCredentials: technician(technicians.updateTechnicianCredentialsAction),
  updateTechnicianSchedule: technician(technicians.updateTechnicianScheduleAction),
  addTechnicianDocuments: technician(technicians.addTechnicianDocumentsAction),
  removeTechnicianDocument: technician(technicians.removeTechnicianDocumentAction),
};
