package com.regentmoney

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Same cases as src/features/pf/epfoSms.test.ts: the two readers must agree. */
class EpfoSmsTest {
    private val epfo = setOf("EPFOHO")

    @Test
    fun onlyEpfoHeaders() {
        assertTrue(EpfoSms.isEpfoSender("VM-EPFOHO", epfo))
        assertTrue(EpfoSms.isEpfoSender("JD-EPFOHO-S", epfo))
        assertTrue(EpfoSms.isEpfoSender("EPFOHO", epfo))
        assertFalse(EpfoSms.isEpfoSender("AX-HDFCBK", epfo))
        assertFalse(EpfoSms.isEpfoSender("+917738299899", epfo))
    }

    @Test
    fun dueMonths() {
        assertEquals("2026-12", EpfoSms.readDueMonth("122026"))
        assertEquals("2026-12", EpfoSms.readDueMonth("202612"))
        assertEquals("2026-11", EpfoSms.readDueMonth("11/2026"))
        assertEquals("2026-11", EpfoSms.readDueMonth("Nov-2026"))
        assertNull(EpfoSms.readDueMonth("132026x"))
    }

    @Test
    fun creditAlert() {
        val c = EpfoSms.parseCredit(
            "Dear XXXXXXXX5458, your passbook balance against XXXXX00000000000000000 is Rs. 5,442/-. " +
                "Contribution of Rs. 5,136/- for due month 122026 has been received.",
        )!!
        assertEquals("2026-12", c.dueMonth)
        assertEquals(5136.0, c.contribution, 0.001)
        assertEquals(5442.0, c.balance!!, 0.001)
        assertEquals("5458", c.tail)
    }

    @Test
    fun notCredits() {
        assertNull(EpfoSms.parseCredit("Your OTP for UAN activation is 123456"))
        assertNull(EpfoSms.parseCredit("Your claim of Rs 5,000 has been settled"))
        assertNull(EpfoSms.parseCredit("Your EPF balance is Rs 5,442"))
    }

    @Test
    fun balanceReplies() {
        val b = EpfoSms.parseBalance("Dear Member, UAN XXXXXXXX5458. EPF Balance: EE AMT: Rs 4,168 ER AMT: Rs 1,274 Pension AMT: Rs 2,894 -EPFO")!!
        assertEquals(5442.0, b.balance, 0.001)
        assertEquals("5458", b.tail)
        assertEquals(5442.0, EpfoSms.parseBalance("Your EPF balance is Rs. 5,442.00 as on 12-12-2026")!!.balance, 0.001)
        assertNull(EpfoSms.parseBalance("Your OTP is 123456. Balance Rs 10"))
    }
}
