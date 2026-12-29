package AI;

import java.util.Random;

public final class AIConstatns {
	public static final Random randomness = new Random(1155);
	private static double Id = 0;

	public static double getId() {
		Id++;
		return Id;
	}

}
