import IesLights from "../ies-lights";
import * as IESNA from "../src";

const SLICE_DISTANCE = 0.25;

class DemoApp {
  public run(): void {
    this.loadLights();
    this.addEventListeners();

    this.iesLightTextArea.value = IesLights[0].data;
    this.updateCanvas();
  }

  private loadLights(): void {
    for (const light of IesLights) {
      const option = document.createElement("option");
      option.textContent = light.name;
      option.value = IesLights.indexOf(light).toString();
      this.iesLightDropdown.appendChild(option);
    }
  }

  private addEventListeners(): void {
    const inputElements = [
      this.iesLightTextArea,
      this.viewDropdown,
      this.distanceSlider,
      this.horizontalAngleSlider,
      this.zoomSlider,
      this.brightnessSlider,
    ];

    for (const element of inputElements) {
      element.oninput = (): void => this.updateCanvas();
    }

    // Refresh everything when a new light is chosen
    this.iesLightDropdown.onchange = (): void => {
      this.iesLightTextArea.value =
        IesLights[this.iesLightDropdown.selectedIndex].data;
      this.updateCanvas();
    };
  }

  private updateCanvas(): void {
    try {
      this.renderLight();
      this.errorMessage.textContent = "";
    } catch (error) {
      // Clear the canvas so it doesn't keep showing the previous light
      this.canvas
        .getContext("2d")
        ?.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.errorMessage.textContent =
        error instanceof Error ? error.message : String(error);
    }
  }

  private renderLight(): void {
    const iesData = IESNA.parse(this.iesLightTextArea.value);
    const brightness = Number(this.brightnessSlider.value);

    const view = this.viewDropdown.value as "slice" | "wall" | "floor";

    // Distance only affects the brightness of a slice, so use a fixed value that looks
    // good with the default brightness
    this.distanceSlider.disabled = view === "slice";
    const distance =
      view === "slice" ? SLICE_DISTANCE : Number(this.distanceSlider.value);

    IESNA.renderToCanvas({
      iesData,
      canvas: this.canvas,
      view,
      distance,
      viewWidth: 5 / Number(this.zoomSlider.value),
      horizontalAngle: Number(this.horizontalAngleSlider.value),
      convertSampleToRGB: (sample): [number, number, number] => [
        sample * brightness,
        sample * brightness * 0.77,
        sample * brightness * 0.55,
      ],
    });
  }

  private readonly canvas = document.getElementsByTagName("canvas")[0];
  private readonly iesLightDropdown = document.getElementById(
    "light",
  ) as HTMLSelectElement;
  private readonly viewDropdown = document.getElementById(
    "view",
  ) as HTMLSelectElement;
  private readonly distanceSlider = document.getElementById(
    "distance",
  ) as HTMLInputElement;
  private readonly horizontalAngleSlider = document.getElementById(
    "horizontal-angle",
  ) as HTMLInputElement;
  private readonly zoomSlider = document.getElementById(
    "zoom",
  ) as HTMLInputElement;
  private readonly brightnessSlider = document.getElementById(
    "brightness",
  ) as HTMLInputElement;
  private readonly errorMessage = document.getElementById(
    "error",
  ) as HTMLElement;
  private readonly iesLightTextArea =
    document.getElementsByTagName("textarea")[0];
}

document.addEventListener("DOMContentLoaded", () => new DemoApp().run());
