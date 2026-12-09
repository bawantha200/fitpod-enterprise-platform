package com.fitpod.socialauth

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FitPodSocialAuthModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FitPodSocialAuth")
    Function("providerAuthAllowed") { false }
  }
}
