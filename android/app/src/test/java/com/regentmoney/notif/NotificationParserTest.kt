package com.regentmoney.notif

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * SYNTHETIC samples written from known formats. Replace / extend with anonymised Phase 0
 * captures (notif-samples/samples.json) before the listener goes live.
 */
class NotificationParserTest {

    private val gpay = "com.google.android.apps.nbu.paisa.user"
    private val phonepe = "com.phonepe.app"
    private val paytm = "net.one97.paytm"
    private val kotak = "com.msf.kbank.mobile"

    private fun parse(pkg: String, title: String?, text: String?) =
        NotificationParser.parse(pkg, NotificationSources.builtIn(pkg)!!, title, text)

    private fun ok(pkg: String, title: String?, text: String?): NotificationParser.ParsedNotification {
        val o = parse(pkg, title, text)
        assertNotNull("expected a transaction, got ${o.reason}", o.parsed)
        return o.parsed!!
    }

    private fun rejected(pkg: String, title: String?, text: String?, reason: String) {
        val o = parse(pkg, title, text)
        assertNull("expected rejection for: $title | $text", o.parsed)
        assertEquals(reason, o.reason)
    }

    // ---- credits ----

    @Test fun gpayNameInTitlePaidYou() {
        val p = ok(gpay, "Rahul Sharma", "Paid you ₹200")
        assertEquals("credit", p.type)
        assertEquals(200.0, p.amount, 0.001)
        assertEquals("Rahul Sharma", p.merchant)
        assertEquals("Google Pay", p.appName)
    }

    @Test fun subjectPaidYouInOneLine() {
        val p = ok(gpay, null, "Priya K paid you ₹1,250.50")
        assertEquals("credit", p.type)
        assertEquals(1250.50, p.amount, 0.001)
        assertEquals("Priya K", p.merchant)
    }

    @Test fun phonepeReceivedFrom() {
        val p = ok(phonepe, "Received ₹500", "Received ₹500 from Amit Verma")
        assertEquals("credit", p.type)
        assertEquals(500.0, p.amount, 0.001)
        assertEquals("Amit Verma", p.merchant)
    }

    @Test fun creditedToBankWithSuffixAndRrn() {
        val p = ok(paytm, "Money received", "₹300 received from neha.s@okaxis. Credited to your bank a/c XX4821. UPI Ref No 432112345678")
        assertEquals("credit", p.type)
        assertEquals(300.0, p.amount, 0.001)
        assertEquals("4821", p.accountSuffix)
        assertEquals("432112345678", p.referenceId)
        assertEquals("vpa:neha.s@okaxis", p.counterpartyKey)
        assertEquals("neha s", p.merchant)
    }

    // ---- debits ----

    @Test fun phonepePaidTo() {
        val p = ok(phonepe, "Payment successful", "Paid ₹120 to Sharma Tea Stall")
        assertEquals("debit", p.type)
        assertEquals(120.0, p.amount, 0.001)
        assertEquals("Sharma Tea Stall", p.merchant)
    }

    @Test fun paytmRsPaidToWithBankEnding() {
        val p = ok(paytm, null, "You paid Rs.49 to Swiggy from HDFC Bank account ending 6090")
        assertEquals("debit", p.type)
        assertEquals(49.0, p.amount, 0.001)
        assertEquals("Swiggy", p.merchant)
        assertEquals("6090", p.accountSuffix)
    }

    @Test fun debitWithoutCounterpartyFallsBackToSpends() {
        val p = ok(gpay, null, "Payment of ₹75 successful")
        assertEquals("debit", p.type)
        assertEquals("Spends", p.merchant)
    }

    // ---- bank apps go through SmsParser ----

    @Test fun kotakBankAlert() {
        val p = ok(kotak, "Kotak Bank", "Rs.500.00 debited from A/c XX1234 to VPA swiggy@icici (UPI Ref No 432112345678)")
        assertEquals("debit", p.type)
        assertEquals(500.0, p.amount, 0.001)
        assertEquals("1234", p.accountSuffix)
        assertEquals("Kotak", p.bankName)
        assertEquals("432112345678", p.referenceId)
    }

    // ---- rejections ----

    @Test fun moneyRequestIsNotATransaction() =
        rejected(gpay, "Rahul Sharma", "Rahul Sharma has requested ₹500", "request")

    @Test fun failedPaymentRejected() =
        rejected(phonepe, "Payment failed", "Payment of ₹120 to Tea Stall failed", "not_completed")

    @Test fun pendingPaymentRejected() =
        rejected(paytm, null, "Your payment of Rs 499 is pending", "not_completed")

    @Test fun cashbackPromoRejected() =
        rejected(phonepe, "Get ₹100 cashback", "Pay electricity bill & win cashback up to ₹100", "promo")

    @Test fun offerRejected() =
        rejected(paytm, "Flat ₹50 off", "Use code SAVE50 on your next order", "promo")

    @Test fun billReminderRejected() =
        rejected(gpay, "Bill reminder", "Your Airtel bill of ₹599 is due tomorrow", "reminder")

    @Test fun otpRejected() =
        rejected(kotak, "Kotak", "123456 is your OTP for transaction of Rs 500. Do not share.", "otp")

    @Test fun noAmountRejected() {
        val o = parse(gpay, "Rahul Sharma", "Paid you")
        assertNull(o.parsed)
    }

    @Test fun emptyRejected() = rejected(gpay, "", "  ", "empty")

    // ---- sources & ids ----

    @Test fun whatsappIsNeverASource() {
        assertNull(NotificationSources.builtIn("com.whatsapp"))
        assertNull(NotificationSources.builtIn("com.whatsapp.w4b"))
    }

    @Test fun notifIdIsStablePerMinuteAndAppAndText() {
        val a = NotificationParser.notifId(phonepe, "Paid ₹20 to Tea Stall", 60_000L)
        val b = NotificationParser.notifId(phonepe, "Paid ₹20 to Tea Stall", 90_000L)
        val laterPayment = NotificationParser.notifId(phonepe, "Paid ₹20 to Tea Stall", 400_000L)
        val otherApp = NotificationParser.notifId(paytm, "Paid ₹20 to Tea Stall", 60_000L)
        assertEquals(a, b)
        assertTrue(a != laterPayment)
        assertTrue(a != otherApp)
        // Server DTO accepts exactly this shape
        assertTrue(Regex("^notif_\\d{1,12}$").matches(a))
    }

    @Test fun rrnTravelsSeparatelyFromTheId() {
        val p = ok(paytm, null, "₹300 received from Neha. UPI Ref No 432112345678")
        assertEquals("432112345678", p.referenceId)
        assertTrue(NotificationParser.notifId(paytm, "x", 0L).startsWith("notif_"))
    }
}
