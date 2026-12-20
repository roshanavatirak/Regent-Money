package com.regentmoney

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

class NativeStoragePackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(
            NativeStorageModule(reactContext),
            SmsModule(reactContext),
            AttributionModule(reactContext),
            VoiceRecognizerModule(reactContext),
            PhoneHintModule(reactContext),
            UpiPayModule(reactContext),
            com.regentmoney.notif.NotificationAccessModule(reactContext)
        )
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<View, ReactShadowNode<*>>> {
        return emptyList()
    }
}
