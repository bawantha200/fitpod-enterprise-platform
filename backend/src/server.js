require("dotenv").config();

const app = require("./app");
const bookingService = require("./services/bookingService");
const { recoverGroupDeadlines } = require("./repositories/groupWalletWorkflowRepository");
const cron = require("node-cron");

const PORT = process.env.PORT || 5000;

// Reconcile expired holds and complete paid bookings every minute.
cron.schedule("* * * * *", async () => {
  try {
    await recoverGroupDeadlines();
  } catch (error) {
    console.error("Group deadline recovery failed:", error.message);
  }
  try {
    const expiredCount =
      await bookingService.releaseExpiredBookingHolds();
    const completedCount = await bookingService.completeEndedBookings();

    if (expiredCount > 0) {
      console.log(`${expiredCount} expired booking hold(s) released.`);
    }
    if (completedCount > 0) {
      console.log(`${completedCount} ended booking(s) marked completed.`);
    }
  } catch (error) {
    console.error("Booking lifecycle update failed:", error.message);
  }
});

app.listen(PORT, () => {
  console.log(`FitPod Backend running on port ${PORT}`);
});
