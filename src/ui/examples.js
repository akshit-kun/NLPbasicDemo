// One-click demos: each is a script of natural-language commands typed into the assistant.
export const DEMOS = [
  {
    id: "living", mode: "cad", title: "Living room", blurb: "Sofa facing a TV, rug, coffee table with things on it",
    steps: [
      "clear the room",
      "add a tv stand and put a tv on it",
      "add a sofa facing the tv",
      "put a rug under the sofa",
      "place a coffee table between the sofa and the tv stand",
      "put a vase and a book on the coffee table",
      "add a floor lamp to the right of the sofa",
      "add a plant to the left of the sofa",
    ],
  },
  {
    id: "study", mode: "cad", title: "Study corner", blurb: "Desk with laptop, mug, lamp; chair; bookshelf with books",
    steps: [
      "clear the room",
      "put a desk and keep a laptop on it",
      "put a mug next to the laptop and a lamp on the left side of the desk",
      "add an office chair in front of the desk facing it",
      "add a bookshelf to the right of the desk",
      "stack 3 books on the second shelf of the bookshelf",
      "put a plant on the top of the bookshelf",
    ],
  },
  {
    id: "dining", mode: "cad", title: "Dining set", blurb: "Table, 6 chairs around it, plates and a bowl of fruit",
    steps: [
      "clear the room",
      "add a table 1.8 m wide",
      "add 6 chairs around the table",
      "put a bowl in the middle of the table",
      "put an apple in the bowl",
      "add a plate on the table and a bottle next to it",
    ],
  },
  {
    id: "alt", mode: "ecad", title: "Alternate blink", blurb: "The exact sentence: resistors → LEDs blinking alternately",
    steps: ["clear the bench", "bro add 2 resistors and connect it to arduino and make them blink alternatively"],
  },
  {
    id: "traffic", mode: "ecad", title: "Traffic light", blurb: "Red, yellow and green LEDs with real timing",
    steps: ["clear the bench", "add a traffic light"],
  },
  {
    id: "knight", mode: "ecad", title: "Knight Rider", blurb: "6 LEDs scanning back and forth",
    steps: ["clear the bench", "add 6 red leds and make them chase back and forth", "make it faster"],
  },
  {
    id: "button", mode: "ecad", title: "Button + buzzer", blurb: "Click the 3D button: LED toggles, buzzer beeps while held",
    steps: ["clear the bench", "add a green led", "add a button on pin 2 and make it toggle the led", "add a buzzer and make it beep when the button is pressed"],
  },
  {
    id: "dimmer", mode: "ecad", title: "Knob dimmer", blurb: "A potentiometer controls LED brightness via PWM",
    steps: ["clear the bench", "add a blue led", "add a potentiometer to control the led brightness"],
  },
  {
    id: "burn", mode: "ecad", title: "What if: no resistor", blurb: "Learn why LEDs need resistors (it burns out!)",
    steps: ["clear the bench", "add a red led without a resistor", "turn it on"],
  },
];

export const SUGGESTIONS = {
  cad: ["make the room cozy", "add a table for 6", "add another chair", "put the plant in the corner", "is the book on the table?", "i need somewhere to sit", "put it back"],
  ecad: ["add 2 resistors and make them blink alternately", "add another led", "make them police lights", "make a doorbell", "what pins are free?", "why isn't led2 blinking?", "a bit slower"],
};
